import type { AddressInfo } from "node:net"
import { CreateTableCommand, DynamoDBClient, waitUntilTableExists } from "@aws-sdk/client-dynamodb"
import dynalite from "dynalite"
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest"
import { createAdminHandler, isAdmin } from "../src/admin-handler"
import { createPublicHandler } from "../src/public-handler"
import { createStore, type Store } from "../src/store"

// Runs the real database code against a local DynamoDB stand-in
const server = dynalite({ createTableMs: 0 })
let client: DynamoDBClient
let store: Store
let tables = 0

const photos = {
  startUpload: vi.fn(),
  publish: vi.fn(async (_uploadId: string, imageId: string) => `photos/${imageId}.jpg`),
  remove: vi.fn(async (_path: string) => {}),
}

beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  client = new DynamoDBClient({
    endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    region: "local",
    credentials: { accessKeyId: "local", secretAccessKey: "local" },
  })
})
afterAll(() => void server.close())

beforeEach(async () => {
  vi.clearAllMocks()
  const TableName = `content-${++tables}`
  await client.send(
    new CreateTableCommand({
      TableName,
      BillingMode: "PAY_PER_REQUEST",
      KeySchema: [{ AttributeName: "pk", KeyType: "HASH" }, { AttributeName: "sk", KeyType: "RANGE" }],
      AttributeDefinitions: [{ AttributeName: "pk", AttributeType: "S" }, { AttributeName: "sk", AttributeType: "S" }],
    }),
  )
  await waitUntilTableExists({ client, maxWaitTime: 10, minDelay: 0.05, maxDelay: 0.1 } as never, { TableName })
  store = createStore(TableName, client)
})

async function request(method: string, path: string, body?: object, groups = "[admins]") {
  const response = await createAdminHandler(store, photos)({
    rawPath: `/api/admin/${path}`,
    body: body && JSON.stringify(body),
    requestContext: { http: { method }, authorizer: { jwt: { claims: { "cognito:groups": groups } } } },
  } as never)
  return { status: response.statusCode, body: JSON.parse(response.body!) }
}
const content = async () => JSON.parse((await createPublicHandler(store)()).body!)
const upload = { uploadId: "any" }
const person = { name: "Eve", role: "", bio: "", phone: "", booking_url: "", booking_platform: "" }

test("only people in the admins group get in", async () => {
  expect(isAdmin({ "cognito:groups": "[editors admins]" })).toBe(true)
  expect(isAdmin({ "cognito:groups": "[not-admins]" })).toBe(false)
  expect(isAdmin({})).toBe(false)
  expect(isAdmin(undefined)).toBe(false)
  expect((await request("POST", "stylists", person, "[editors]")).status).toBe(403)
  expect((await content()).stylists).toEqual([])
})

test("stylists can be added, edited and deleted, and keep their order", async () => {
  await request("POST", "stylists", person)
  await request("POST", "stylists", { ...person, name: "Finn" })
  const [eve] = (await content()).stylists
  expect((await request("PUT", `stylists/${eve.id}`, { ...person, name: "Eva" })).status).toBe(200)
  expect((await content()).stylists.map((s: { name: string }) => s.name)).toEqual(["Eva", "Finn"])

  await request("DELETE", `stylists/${eve.id}`)
  expect((await content()).stylists.map((s: { name: string }) => s.name)).toEqual(["Finn"])
  expect((await request("DELETE", `stylists/${eve.id}`)).status).toBe(409)
  expect((await request("PUT", `stylists/${eve.id}`, person)).status).toBe(409)
})

test("bad input is refused with a message for each field", async () => {
  const { status, body } = await request("POST", "stylists", { ...person, name: " ", booking_url: "javascript:alert(1)" })
  expect(status).toBe(400)
  expect(Object.keys(body.fieldErrors)).toEqual(["name", "booking_url"])
  expect((await request("PUT", "services/made-up", { title: "x" })).status).toBe(409)
  expect((await request("PUT", "slots/made-up", upload)).status).toBe(409)
})

test("replacing a photo deletes the old file, unless another spot uses it", async () => {
  await request("PUT", "slots/hero", upload)
  const first = (await content()).slots[0].image
  await request("PUT", "slots/about", { imageId: first.id })
  await request("PUT", "slots/hero", upload)
  expect(photos.remove).not.toHaveBeenCalled()

  await request("PUT", "slots/about", upload)
  expect(photos.remove).toHaveBeenCalledExactlyOnceWith(first.url.slice(1))
  expect((await request("PUT", "slots/hero", { imageId: first.id })).status).toBe(409)
})

test("a deleted built-in photo stays empty until it is restored", async () => {
  await request("DELETE", "slots/hero")
  expect((await content()).slots).toEqual([{ key: "hero", section: "hero", position: 0, image: null }])
  await request("POST", "slots/hero/restore")
  expect((await content()).slots).toEqual([])
})

test("gallery photos are added at the end and vanish when deleted", async () => {
  await request("POST", "gallery", upload)
  await request("POST", "gallery", upload)
  const slots = (await content()).slots
  expect(slots.map((slot: { position: number }) => slot.position).sort()).toEqual([5, 6])
  await request("DELETE", `slots/${encodeURIComponent(slots[0].key)}`)
  expect((await content()).slots).toHaveLength(1)
})

test("deleting a stylist deletes their photo", async () => {
  await request("POST", "stylists", { ...person, ...upload })
  const { stylists, slots } = await content()
  expect(slots[0].key).toBe(`stylist:${stylists[0].id}`)
  await request("DELETE", `stylists/${stylists[0].id}`)
  expect((await content()).slots).toEqual([])
  expect(photos.remove).toHaveBeenCalledOnce()
})

test("details are kept when their photo fails", async () => {
  photos.publish.mockRejectedValueOnce(new Error("S3 is down"))
  const { status, body } = await request("PUT", "services/barber-mens-haircuts-jose", {
    title: "Fade", description: "", price: "$45", duration: "", ...upload,
  })
  expect(status).toBe(200)
  expect(body.warning).toContain("the photo was not")
  expect((await content()).serviceText["barber-mens-haircuts-jose"].price).toBe("$45")
})
