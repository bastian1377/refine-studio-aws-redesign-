import { randomUUID } from "node:crypto"
import { CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, NoSuchKey, S3Client } from "@aws-sdk/client-s3"
import { createPresignedPost } from "@aws-sdk/s3-presigned-post"
import { MAX_UPLOAD_BYTES, sniffImage } from "@refinery/shared"
import { UserError } from "./http"

/**
 * Photos go straight from the browser to S3, so they never pass through API Gateway or Lambda.
 * They land in pending/, which nobody can view, and move to photos/ once they are checked.
 * A lifecycle rule empties pending/ after a day.
 */
export function createPhotos(bucket: string, client = new S3Client({})) {
  const pendingKey = (uploadId: string) => {
    if (!/^[0-9a-f-]{36}$/.test(uploadId)) throw new UserError("Choose a photo first.")
    return `pending/${uploadId}`
  }

  return {
    /** A form that lets the browser upload one photo, of a limited size, for the next five minutes. */
    async startUpload(contentType: string) {
      const uploadId = randomUUID()
      const { url, fields } = await createPresignedPost(client, {
        Bucket: bucket,
        Key: pendingKey(uploadId),
        Fields: { "Content-Type": contentType },
        Conditions: [["content-length-range", 1, MAX_UPLOAD_BYTES]],
        Expires: 300,
      })
      return { uploadId, url, fields }
    },

    /** Checks an upload really is an image, then publishes it. Returns its public path. */
    async publish(uploadId: string, imageId: string): Promise<string> {
      const Key = pendingKey(uploadId)
      const head = await client
        .send(new GetObjectCommand({ Bucket: bucket, Key, Range: "bytes=0-15" }))
        .catch((error) => {
          if (error instanceof NoSuchKey) throw new UserError("That upload has expired. Choose the photo again.", 409)
          throw error
        })
      const type = sniffImage(await head.Body!.transformToByteArray())
      if (!type) {
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key }))
        throw new UserError("Choose a JPG, PNG or WebP photo.")
      }

      const path = `photos/${imageId}.${type.extension}`
      await client.send(
        new CopyObjectCommand({
          Bucket: bucket,
          Key: path,
          CopySource: `${bucket}/${Key}`,
          CopySourceIfMatch: head.ETag, // The same file that was just checked
          MetadataDirective: "REPLACE",
          ContentType: type.mimeType,
          CacheControl: "public, max-age=31536000, immutable",
        }),
      )
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key }))
      return path
    },

    async remove(path: string) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: path }))
    },
  }
}

export type Photos = ReturnType<typeof createPhotos>
