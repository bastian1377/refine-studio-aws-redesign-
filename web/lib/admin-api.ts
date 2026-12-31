import type { ServiceText, StoredContent, Stylist } from "@refinery/shared"
import { getToken } from "@/lib/auth"
import { prepareImage } from "@/lib/prepare-image"

export type ActionResult =
  | { ok: true; warning?: string }
  | { ok: false; error: string; expired?: boolean; fieldErrors?: Record<string, string> }

/** An error about a chosen photo, written for the owner to read. */
export class PhotoError extends Error {}

const EXPIRED = "Your login has expired. Log in again to continue."

type Reply<T> = { ok: true; data: T } | { ok: false; error: string; expired?: boolean; fieldErrors?: Record<string, string> }

async function call<T>(method: string, path: string, body?: object): Promise<Reply<T>> {
  const token = getToken()
  if (!token) return { ok: false, error: EXPIRED, expired: true }
  const response = await fetch(`/api/admin/${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body && { "content-type": "application/json" }) },
    body: body && JSON.stringify(body),
  })
  if (response.status === 401) return { ok: false, error: EXPIRED, expired: true }
  const data = await response.json()
  if (response.ok) return { ok: true, data }
  // API Gateway's own errors, such as too many requests, use "message"
  return { ok: false, error: data.error ?? "The website is busy. Try again in a moment.", fieldErrors: data.fieldErrors }
}

async function change(method: string, path: string, body?: object): Promise<ActionResult> {
  const reply = await call<{ warning?: string }>(method, path, body)
  return reply.ok ? { ok: true, warning: reply.data.warning } : reply
}

export const loadContent = () => call<StoredContent>("GET", "content")

/** Shrinks a photo, then sends it straight to S3 with a short-lived form from the API. */
async function sendPhoto(file: File): Promise<string> {
  const photo = await prepareImage(file).catch((error: Error) => {
    throw new PhotoError(error.message)
  })
  const reply = await call<{ uploadId: string; url: string; fields: Record<string, string> }>("POST", "uploads", {
    contentType: photo.type,
  })
  if (!reply.ok) throw new PhotoError(reply.error)

  const form = new FormData()
  for (const [name, value] of Object.entries(reply.data.fields)) form.set(name, value)
  form.set("file", photo) // S3 ignores anything after the file, so it goes last
  const upload = await fetch(reply.data.url, { method: "POST", body: form })
  if (!upload.ok) throw new PhotoError("The photo could not be uploaded. Try again in a moment.")
  return reply.data.uploadId
}

const withPhoto = async <T extends object>(fields: T, photo?: File) =>
  photo ? { ...fields, uploadId: await sendPhoto(photo) } : fields

const slotPath = (key: string) => `slots/${encodeURIComponent(key)}`

/** Without a spot, the photo is added to the end of the gallery. */
export async function uploadPhoto(slotKey: string | null, file: File) {
  const body = { uploadId: await sendPhoto(file) }
  return slotKey ? change("PUT", slotPath(slotKey), body) : change("POST", "gallery", body)
}

export const assignExistingPhoto = (slotKey: string | null, imageId: string) =>
  slotKey ? change("PUT", slotPath(slotKey), { imageId }) : change("POST", "gallery", { imageId })

export const deletePhoto = (slotKey: string) => change("DELETE", slotPath(slotKey))

/** Goes back to the picture that ships with the site. */
export const restoreOriginalPhoto = (slotKey: string) => change("POST", `${slotPath(slotKey)}/restore`)

export const saveService = async (id: string, fields: ServiceText, photo?: File) =>
  change("PUT", `services/${encodeURIComponent(id)}`, await withPhoto(fields, photo))

type StylistForm = Record<keyof Omit<Stylist, "id">, string>

export async function saveStylist(id: string | null, fields: StylistForm, photo?: File) {
  const body = await withPhoto(fields, photo)
  return id ? change("PUT", `stylists/${encodeURIComponent(id)}`, body) : change("POST", "stylists", body)
}

export const deleteStylist = (id: string) => change("DELETE", `stylists/${encodeURIComponent(id)}`)
