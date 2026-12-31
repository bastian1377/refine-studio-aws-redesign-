import { randomUUID } from "node:crypto"
import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from "aws-lambda"
import {
  ACCEPTED_IMAGE_TYPES,
  fixedSlots,
  serviceCategories,
  serviceSlotKey,
  serviceTextSchema,
  stylistSchema,
  stylistSlotKey,
} from "@refinery/shared"
import type { ZodType } from "zod"
import { UserError, json } from "./http"
import type { Photos } from "./photos"
import type { SlotTarget, Store } from "./store"

export const ADMIN_GROUP = "admins"

type Body = Record<string, unknown>
type Result = { warning?: string } | object | void
type Route = [method: string, path: RegExp, run: (id: string, body: Body) => Promise<Result>]

/**
 * API Gateway has already checked that the token is real and unexpired. This checks the person is
 * in the "admins" group. API Gateway passes the groups on as text, such as "[admins editors]".
 */
export function isAdmin(claims: Record<string, unknown> | undefined) {
  const groups = String(claims?.["cognito:groups"] ?? "")
  return groups.replace(/^\[|\]$/g, "").split(/[\s,]+/).includes(ADMIN_GROUP)
}

function validate<T>(schema: ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input)
  if (parsed.success) return parsed.data
  const fieldErrors: Record<string, string> = {}
  for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message
  throw new UserError("Check the highlighted fields.", 400, fieldErrors)
}

const text = (value: unknown) => (typeof value === "string" ? value : "")

export function createAdminHandler(store: Store, photos: Photos) {
  // ------------------------------------------------------------ Photo spots

  /** Looks a spot up by key, so a request cannot invent new ones. */
  async function findSlot(key: string): Promise<SlotTarget> {
    const fixed = fixedSlots.find((slot) => slot.key === key)
    if (fixed) return { key, section: fixed.section, position: fixed.position }

    const { stylists, slots } = await store.readAll()
    const stylist = stylists.find(({ id }) => stylistSlotKey(id) === key)
    if (stylist) return { key, section: "stylists", position: stylist.sort_order }
    const added = slots.find((slot) => slot.key === key && slot.section === "gallery")
    if (added) return { key, section: "gallery", position: added.position }
    throw new UserError("That photo spot no longer exists. Refresh the page and try again.", 409)
  }

  async function newGallerySlot(): Promise<SlotTarget> {
    const { slots } = await store.readAll()
    const taken = [...fixedSlots, ...slots].filter((slot) => slot.section === "gallery").map((slot) => slot.position)
    return { key: `gallery:${randomUUID()}`, section: "gallery", position: Math.max(...taken) + 1 }
  }

  async function currentImageId(slotKey: string) {
    return (await store.readAll()).slots.find((slot) => slot.key === slotKey)?.image_id
  }

  /**
   * Deletes a photo once no spot uses it. The owner's change is already saved by now, so a failure
   * here is a warning, not an error.
   */
  async function removeIfUnused(imageId: string | undefined): Promise<string | undefined> {
    if (!imageId) return
    try {
      const { slots, images } = await store.readAll()
      const image = images.get(imageId)
      if (!image || slots.some((slot) => slot.image_id === imageId)) return
      // File first: if this fails, the record stays and still points at the leftover file
      await photos.remove(image.path)
      await store.removeImage(imageId)
    } catch (error) {
      console.error("Photo cleanup failed", imageId, error)
      return "Your change was saved, but the old photo file could not be removed from storage."
    }
  }

  /** Fills a spot with a new upload or with a photo that is already on the site. */
  async function fillSlot(slot: SlotTarget, body: Body): Promise<Result> {
    const { slots, images } = await store.readAll()
    const previous = slots.find(({ key }) => key === slot.key)?.image_id
    let imageId = text(body.imageId)
    if (imageId) {
      if (!images.has(imageId)) {
        throw new UserError("That photo no longer exists. Refresh the page and choose another.", 409)
      }
    } else {
      imageId = randomUUID()
      const path = await photos.publish(text(body.uploadId), imageId)
      try {
        await store.addImage({ id: imageId, path })
      } catch (error) {
        await photos.remove(path)
        throw error
      }
    }
    try {
      await store.assignSlot(slot, imageId)
    } catch (error) {
      await removeIfUnused(imageId)
      throw error
    }
    return { warning: previous === imageId ? undefined : await removeIfUnused(previous) }
  }

  /**
   * Adds the optional photo of a form whose details are already saved. A failure is a warning,
   * because an error would invite saving (or adding a stylist) twice.
   */
  async function saveFormPhoto(slotKey: string, body: Body): Promise<Result> {
    if (!body.uploadId) return
    try {
      return await fillSlot(await findSlot(slotKey), { uploadId: body.uploadId })
    } catch (error) {
      console.error("Form photo failed", error)
      const reason = error instanceof UserError ? ` ${error.message}` : ""
      return { warning: `The details were saved, but the photo was not.${reason} Edit it again to retry.` }
    }
  }

  // ------------------------------------------------------------ Routes

  const routes: Route[] = [
    ["GET", /^content$/, () => store.readContent()],

    ["POST", /^uploads$/, async (_, body) => {
      const type = text(body.contentType)
      if (!ACCEPTED_IMAGE_TYPES.includes(type)) throw new UserError("Choose a JPG, PNG or WebP photo.")
      return photos.startUpload(type)
    }],

    ["POST", /^gallery$/, async (_, body) => fillSlot(await newGallerySlot(), body)],
    ["PUT", /^slots\/([^/]+)$/, async (key, body) => fillSlot(await findSlot(key), body)],

    ["DELETE", /^slots\/([^/]+)$/, async (key) => {
      const slot = await findSlot(key)
      const previous = await currentImageId(key)
      const isAddedGalleryPhoto = slot.section === "gallery" && !fixedSlots.some((fixed) => fixed.key === key)
      // Other spots are remembered as empty, so the built-in picture does not come back
      if (isAddedGalleryPhoto) await store.clearSlot(key)
      else await store.assignSlot(slot, null)
      return { warning: await removeIfUnused(previous) }
    }],

    ["POST", /^slots\/([^/]+)\/restore$/, async (key) => {
      const previous = await currentImageId(key)
      await store.clearSlot(key)
      return { warning: await removeIfUnused(previous) }
    }],

    ["PUT", /^services\/([^/]+)$/, async (id, body) => {
      if (!serviceCategories.some((category) => category.services.some((service) => service.id === id))) {
        throw new UserError("That service no longer exists. Refresh the page.", 409)
      }
      await store.saveService(id, validate(serviceTextSchema, body))
      return saveFormPhoto(serviceSlotKey(id), body)
    }],

    ["POST", /^stylists$/, async (_, body) => {
      const id = await store.addStylist(validate(stylistSchema, body))
      return saveFormPhoto(stylistSlotKey(id), body)
    }],

    ["PUT", /^stylists\/([^/]+)$/, async (id, body) => {
      await store.updateStylist(id, validate(stylistSchema, body))
      return saveFormPhoto(stylistSlotKey(id), body)
    }],

    ["DELETE", /^stylists\/([^/]+)$/, async (id) => {
      const photo = await currentImageId(stylistSlotKey(id))
      await store.deleteStylist(id)
      return { warning: await removeIfUnused(photo) }
    }],
  ]

  return async (event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<APIGatewayProxyStructuredResultV2> => {
    try {
      if (!isAdmin(event.requestContext.authorizer?.jwt?.claims)) {
        return json(403, { error: "This account is not allowed to make changes." })
      }

      const path = event.rawPath.replace(/^\/api\/admin\//, "")
      for (const [method, pattern, run] of routes) {
        const match = method === event.requestContext.http.method && pattern.exec(path)
        if (!match) continue
        return json(200, (await run(decodeURIComponent(match[1] ?? ""), parseBody(event))) ?? {})
      }
      throw new UserError("There is nothing at this address.")
    } catch (error) {
      if (error instanceof UserError) {
        return json(error.status, { error: error.message, fieldErrors: error.fieldErrors })
      }
      console.error("Admin request failed", error)
      return json(500, { error: "Something went wrong and the change was not saved. Try again in a moment." })
    }
  }
}

function parseBody(event: APIGatewayProxyEventV2WithJWTAuthorizer): Body {
  if (!event.body) return {}
  try {
    const raw = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString() : event.body
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === "object") return parsed as Body
  } catch {
    // Handled below
  }
  throw new UserError("That request could not be read.")
}
