/**
 * Runs the whole site on this computer, without an AWS account: npm run dev
 *
 * The Lambda code is the real thing, talking to a small DynamoDB stand-in. S3, Cognito and API
 * Gateway are played by the few lines below. Data is kept in memory, so stopping it resets everything.
 */
import { spawn } from "node:child_process"
import { createRequire } from "node:module"
import { createServer, type IncomingMessage } from "node:http"
import type { AddressInfo } from "node:net"
import { randomUUID } from "node:crypto"
import { CreateTableCommand, DynamoDBClient, waitUntilTableExists } from "@aws-sdk/client-dynamodb"
import { PutCommand } from "@aws-sdk/lib-dynamodb"
import dynalite from "dynalite"
import { defaultStylists, sniffImage } from "@marigold/shared"
import { createAdminHandler } from "../api/src/admin-handler"
import { UserError } from "../api/src/http"
import { createPublicHandler } from "../api/src/public-handler"
import { createStore } from "../api/src/store"

const EMAIL = "owner@example.com"
const PASSWORD = "demo-password"
const PORT = Number(process.env.PORT ?? 3000)

// ------------------------------------------------------------ DynamoDB
const database = dynalite({ createTableMs: 0 })
await new Promise<void>((done) => database.listen(0, "127.0.0.1", done))
const client = new DynamoDBClient({
  endpoint: `http://127.0.0.1:${(database.address() as AddressInfo).port}`,
  region: "local",
  credentials: { accessKeyId: "local", secretAccessKey: "local" },
})
const TableName = "content"
await client.send(
  new CreateTableCommand({
    TableName,
    BillingMode: "PAY_PER_REQUEST",
    KeySchema: [{ AttributeName: "pk", KeyType: "HASH" }, { AttributeName: "sk", KeyType: "RANGE" }],
    AttributeDefinitions: [{ AttributeName: "pk", AttributeType: "S" }, { AttributeName: "sk", AttributeType: "S" }],
  }),
)
await waitUntilTableExists({ client, minDelay: 1, maxDelay: 1, maxWaitTime: 10 }, { TableName })
for (const [index, stylist] of defaultStylists.entries()) {
  await client.send(
    new PutCommand({
      TableName,
      Item: { pk: "SITE", sk: `STYLIST#${stylist.id}`, sort_order: index + 1, ...stylist },
    }) as never,
  )
}
const store = createStore(TableName, client)

// ------------------------------------------------------------ S3
const files = new Map<string, { body: Buffer; type: string }>()
const photos = {
  async startUpload(contentType: string) {
    const uploadId = randomUUID()
    return { uploadId, url: "/dev/upload", fields: { key: `pending/${uploadId}`, "Content-Type": contentType } }
  },
  async publish(uploadId: string, imageId: string) {
    const upload = files.get(`pending/${uploadId}`)
    const type = upload && sniffImage(upload.body)
    if (!type) throw new UserError("Choose a JPG, PNG or WebP photo.")
    files.delete(`pending/${uploadId}`)
    const path = `photos/${imageId}.${type.extension}`
    files.set(path, { body: upload.body, type: type.mimeType })
    return path
  },
  async remove(path: string) {
    files.delete(path)
  },
}

// ------------------------------------------------------------ Cognito
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url")
const token = `${encode({ alg: "none" })}.${encode({ "cognito:groups": ["admins"] })}.${randomUUID()}`

function login({ AuthParameters: given }: { AuthParameters?: { USERNAME: string; PASSWORD: string } }) {
  return given?.USERNAME === EMAIL && given.PASSWORD === PASSWORD
    ? { status: 200, body: { AuthenticationResult: { AccessToken: token, ExpiresIn: 3600 } } }
    : { status: 400, body: { __type: "NotAuthorizedException", message: "Incorrect username or password." } }
}

// ------------------------------------------------------------ API Gateway and CloudFront
const publicHandler = createPublicHandler(store)
const adminHandler = createAdminHandler(store, photos)

async function read(request: IncomingMessage) {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk)
  return Buffer.concat(chunks)
}

const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url!, "http://localhost")
  const send = (status: number, body: string | Buffer, type = "application/json") =>
    response.writeHead(status, { "content-type": type }).end(body)
  try {
    const body = await read(request)
    if (pathname === "/config.json") {
      return send(200, JSON.stringify({ userPoolClientId: "local", authUrl: "/dev/login" }))
    }
    if (pathname === "/dev/login") {
      const answer = login(JSON.parse(body.toString()))
      return send(answer.status, JSON.stringify(answer.body))
    }
    if (pathname === "/dev/upload") {
      const form = await new Response(body, { headers: { "content-type": request.headers["content-type"]! } }).formData()
      const file = form.get("file") as File
      files.set(String(form.get("key")), { body: Buffer.from(await file.arrayBuffer()), type: file.type })
      return response.writeHead(204).end()
    }
    if (pathname.startsWith("/photos/")) {
      const file = files.get(pathname.slice(1))
      return file ? send(200, file.body, file.type) : send(404, "Not found", "text/plain")
    }
    if (pathname === "/api/content") {
      const answer = await publicHandler()
      return send(answer.statusCode!, answer.body!)
    }
    if (pathname.startsWith("/api/admin/")) {
      if (request.headers.authorization !== `Bearer ${token}`) return send(401, '{"message":"Unauthorized"}')
      const answer = await adminHandler({
        rawPath: pathname,
        body: body.length ? body.toString() : undefined,
        isBase64Encoded: false,
        requestContext: {
          http: { method: request.method },
          authorizer: { jwt: { claims: { "cognito:groups": "[admins]" } } },
        },
      } as never)
      return send(answer.statusCode!, answer.body!)
    }
    send(404, '{"message":"Not Found"}')
  } catch (error) {
    console.error(error)
    send(500, '{"message":"Internal Server Error"}')
  }
})
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))

// ------------------------------------------------------------ The website
const nextCli = createRequire(import.meta.url).resolve("next/dist/bin/next")
const website = spawn(process.execPath, [nextCli, "dev", "--port", String(PORT)], {
  cwd: new URL("../web", import.meta.url),
  stdio: "inherit",
  env: { ...process.env, DEV_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}` },
})
website.on("exit", (code) => process.exit(code ?? 0))
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => website.kill(signal))

console.log(`
  Website:    http://localhost:${PORT}
  Dashboard:  http://localhost:${PORT}/admin/
  Login:      ${EMAIL}  /  ${PASSWORD}
`)
