import {
  ABOUT_SLOT,
  HERO_SLOT,
  LOGO_SLOT,
  fixedSlots,
  gallerySlotsWith,
  resolveSlot,
  serviceSlotKey,
  stylistSlot,
  type SlotRow,
} from "./image-slots"
import { serviceCategories, type ServiceText } from "./services"
import { defaultStylists, type Stylist } from "./stylists"

/** What the API returns: only the things the owner has changed, plus the stylists. */
export type StoredContent = {
  stylists: Stylist[]
  slots: SlotRow[]
  serviceText: Record<string, ServiceText>
}

export type PublicStylist = Stylist & { photo: string | null }

/** What the pages show: stored changes laid over the content that ships with the site. */
export type SiteContent = {
  logo: string | null
  hero: string | null
  about: string | null
  gallery: { key: string; src: string }[]
  stylists: PublicStylist[]
  servicePhotos: Record<string, string | null>
  serviceText: Record<string, ServiceText>
}

export function buildSiteContent({ stylists, slots, serviceText }: StoredContent): SiteContent {
  const rows = new Map(slots.map((row) => [row.key, row]))
  const photos = new Map(fixedSlots.map((slot) => [slot.key, resolveSlot(slot, rows)]))

  return {
    logo: photos.get(LOGO_SLOT) ?? null,
    hero: photos.get(HERO_SLOT) ?? null,
    about: photos.get(ABOUT_SLOT) ?? null,
    gallery: gallerySlotsWith(slots).flatMap((slot) => {
      const src = resolveSlot(slot, rows)
      return src ? [{ key: slot.key, src }] : []
    }),
    stylists: stylists.map((stylist, index) => ({ ...stylist, photo: resolveSlot(stylistSlot(stylist, index), rows) })),
    servicePhotos: Object.fromEntries(
      serviceCategories.flatMap((category) =>
        category.services.map((service) => [service.id, photos.get(serviceSlotKey(service.id)) ?? null]),
      ),
    ),
    serviceText,
  }
}

/** The page before the API has answered, or if it cannot be reached. */
export const defaultContent = buildSiteContent({ stylists: defaultStylists, slots: [], serviceText: {} })
