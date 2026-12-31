import { randomUUID } from "node:crypto"
import { ConditionalCheckFailedException, DynamoDBClient } from "@aws-sdk/client-dynamodb"
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb"
import { stylistSlotKey, type ServiceText, type SlotSection, type StoredContent, type Stylist } from "@refinery/shared"
import { UserError } from "./http"

/**
 * One table, one partition. Every item belongs to the same salon, so they share pk "SITE" and the
 * whole website loads with a single Query. The start of sk says what kind of item it is:
 *
 *   STYLIST#<id>   a person clients can book
 *   SLOT#<key>     a photo spot the owner has changed (no image_id means "show nothing")
 *   SERVICE#<id>   service text the owner has edited
 *   IMAGE#<id>     an uploaded photo and where it is in S3
 */
export const PK = "SITE"
export const sk = {
  stylist: (id: string) => `STYLIST#${id}`,
  slot: (key: string) => `SLOT#${key}`,
  service: (id: string) => `SERVICE#${id}`,
  image: (id: string) => `IMAGE#${id}`,
}

type StylistItem = Stylist & { sort_order: number }
type SlotItem = { key: string; section: SlotSection; position: number; image_id?: string }
type ImageItem = { id: string; path: string }
type ServiceItem = ServiceText & { service_id: string }
type StylistFields = Omit<Stylist, "id">

export type SlotTarget = Omit<SlotItem, "image_id">

export type Everything = {
  stylists: StylistItem[]
  slots: SlotItem[]
  images: Map<string, ImageItem>
  services: ServiceItem[]
}

export function createStore(tableName: string, client = new DynamoDBClient({})) {
  const db = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } })
  const key = (sortKey: string) => ({ TableName: tableName, Key: { pk: PK, sk: sortKey } })
  const item = (sortKey: string, fields: object) => ({
    TableName: tableName,
    Item: { ...fields, pk: PK, sk: sortKey, updated_at: new Date().toISOString() },
  })

  async function readAll(): Promise<Everything> {
    const found: Everything = { stylists: [], slots: [], images: new Map(), services: [] }
    let ExclusiveStartKey: Record<string, unknown> | undefined
    do {
      const page = await db.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: "pk = :pk",
          ExpressionAttributeValues: { ":pk": PK },
          // So the dashboard always sees the change it just made
          ConsistentRead: true,
          ExclusiveStartKey,
        }),
      )
      for (const { pk: _pk, sk: sortKey, updated_at: _updated, ...fields } of page.Items ?? []) {
        if (sortKey.startsWith("STYLIST#")) found.stylists.push(fields as StylistItem)
        else if (sortKey.startsWith("SLOT#")) found.slots.push(fields as SlotItem)
        else if (sortKey.startsWith("IMAGE#")) found.images.set(fields.id, fields as ImageItem)
        else if (sortKey.startsWith("SERVICE#")) found.services.push(fields as ServiceItem)
      }
      ExclusiveStartKey = page.LastEvaluatedKey
    } while (ExclusiveStartKey)
    found.stylists.sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id))
    return found
  }

  return {
    readAll,

    async readContent(): Promise<StoredContent> {
      const { stylists, slots, images, services } = await readAll()
      return {
        stylists: stylists.map(({ sort_order: _order, ...stylist }) => stylist),
        slots: slots.map(({ image_id, ...slot }) => {
          const image = image_id ? images.get(image_id) : undefined
          return { ...slot, image: image ? { id: image.id, url: `/${image.path}` } : null }
        }),
        serviceText: Object.fromEntries(services.map(({ service_id, ...text }) => [service_id, text])),
      }
    },

    async addImage(image: ImageItem) {
      await db.send(new PutCommand(item(sk.image(image.id), image)))
    },

    async removeImage(id: string) {
      await db.send(new DeleteCommand(key(sk.image(id))))
    },

    /** Points a spot at a photo, or at nothing. */
    async assignSlot(slot: SlotTarget, imageId: string | null) {
      await db.send(new PutCommand(item(sk.slot(slot.key), { ...slot, image_id: imageId ?? undefined })))
    },

    async clearSlot(slotKey: string) {
      await db.send(new DeleteCommand(key(sk.slot(slotKey))))
    },

    async saveService(id: string, text: ServiceText) {
      await db.send(new PutCommand(item(sk.service(id), { ...text, service_id: id })))
    },

    async addStylist(fields: StylistFields): Promise<string> {
      const { stylists } = await readAll()
      const id = randomUUID()
      const sort_order = Math.max(0, ...stylists.map((stylist) => stylist.sort_order)) + 1
      await db.send(new PutCommand(item(sk.stylist(id), { ...fields, id, sort_order })))
      return id
    },

    async updateStylist(id: string, fields: StylistFields) {
      const gone = new UserError("That stylist no longer exists. Refresh the page.", 409)
      const { Item: current } = await db.send(new GetCommand(key(sk.stylist(id))))
      if (!current) throw gone
      try {
        await db.send(
          new PutCommand({
            ...item(sk.stylist(id), { ...fields, id, sort_order: current.sort_order }),
            ConditionExpression: "attribute_exists(pk)",
          }),
        )
      } catch (error) {
        throw error instanceof ConditionalCheckFailedException ? gone : error
      }
    },

    /** The stylist goes first: if the second step fails, the leftover photo spot is never shown. */
    async deleteStylist(id: string) {
      try {
        await db.send(new DeleteCommand({ ...key(sk.stylist(id)), ConditionExpression: "attribute_exists(pk)" }))
      } catch (error) {
        if (!(error instanceof ConditionalCheckFailedException)) throw error
        throw new UserError("That stylist was already deleted. Refresh the page.", 409)
      }
      await db.send(new DeleteCommand(key(sk.slot(stylistSlotKey(id)))))
    },
  }
}

export type Store = ReturnType<typeof createStore>
