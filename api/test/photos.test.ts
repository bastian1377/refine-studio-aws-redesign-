import { CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, NoSuchKey, S3Client } from "@aws-sdk/client-s3"
import { mockClient } from "aws-sdk-client-mock"
import { beforeEach, expect, test } from "vitest"
import { createPhotos } from "../src/photos"

const client = new S3Client({ region: "us-east-1", credentials: { accessKeyId: "test", secretAccessKey: "test" } })
const s3 = mockClient(client)
const photos = createPhotos("bucket", client)
const uploadId = "00000000-0000-4000-8000-000000000000"
const file = (...bytes: number[]) =>
  s3.on(GetObjectCommand).resolves({ ETag: '"1"', Body: { transformToByteArray: async () => new Uint8Array(bytes) } as never })

beforeEach(() => s3.reset())

test("the upload form only allows one pending file, of the right type and size", async () => {
  const { fields, url, uploadId } = await photos.startUpload("image/png")
  // Must match the address the Content-Security-Policy allows in infra/lib/site-stack.ts
  expect(url).toBe("https://bucket.s3.us-east-1.amazonaws.com/")
  const { conditions } = JSON.parse(Buffer.from(fields.Policy, "base64").toString())
  expect(conditions).toContainEqual(["content-length-range", 1, 4 * 1024 * 1024])
  expect(conditions).toContainEqual({ key: `pending/${uploadId}` })
  expect(conditions).toContainEqual({ "Content-Type": "image/png" })
})

test("a real image is published under the type its bytes show", async () => {
  file(0xff, 0xd8, 0xff)
  expect(await photos.publish(uploadId, "new")).toBe("photos/new.jpg")
  expect(s3.commandCalls(CopyObjectCommand)[0].args[0].input).toMatchObject({
    Key: "photos/new.jpg",
    CopySource: `bucket/pending/${uploadId}`,
    ContentType: "image/jpeg",
  })
})

test("a file that only claims to be an image is deleted, not published", async () => {
  file(...Buffer.from("<script>"))
  await expect(photos.publish(uploadId, "new")).rejects.toThrow("Choose a JPG, PNG or WebP photo.")
  expect(s3.commandCalls(CopyObjectCommand)).toHaveLength(0)
  expect(s3.commandCalls(DeleteObjectCommand)).toHaveLength(1)
})

test("expired and made-up uploads are refused", async () => {
  s3.on(GetObjectCommand).rejects(new NoSuchKey({ message: "", $metadata: {} }))
  await expect(photos.publish(uploadId, "new")).rejects.toThrow("expired")
  await expect(photos.publish("../photos/other", "new")).rejects.toThrow("Choose a photo first.")
})
