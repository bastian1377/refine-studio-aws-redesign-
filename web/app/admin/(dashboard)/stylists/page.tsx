"use client"

import { resolveSlot, serviceCategories, stylistSlot } from "@marigold/shared"
import { useContent } from "@/components/admin/content-provider"
import { StylistManager } from "@/components/admin/stylist-manager"

export default function StylistsPage() {
  const { stylists, slots: slotRows } = useContent().content
  const rows = new Map(slotRows.map((row) => [row.key, row]))
  const services = serviceCategories.flatMap((category) => category.services)

  return (
    <StylistManager
      stylists={stylists.map((stylist, index) => ({
        ...stylist,
        photo: resolveSlot(stylistSlot(stylist, index), rows),
        serviceCount: services.filter((service) => service.stylistId === stylist.id).length,
      }))}
    />
  )
}
