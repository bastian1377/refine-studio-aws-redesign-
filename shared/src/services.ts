import { z } from "zod"

export type Service = {
  /** Stable id. Uploaded photos and edited text are linked to it, so do not change it once the site is live. */
  id: string
  title: string
  description: string
  price: string
  duration: string
  stylistId: string
  /** Picture in web/public used until the owner uploads one. */
  defaultImage: string | null
}

/** The parts of a service the owner can change in the dashboard. */
export type ServiceText = Pick<Service, "title" | "description" | "price" | "duration">

export const serviceTextSchema = z.object({
  title: z.string().trim().min(1, "Enter a title.").max(80, "Title can be at most 80 characters."),
  description: z
    .string()
    .transform((value) => value.replace(/\r\n/g, "\n").trim()) // Forms send line breaks as two characters
    .pipe(z.string().max(500, "Description can be at most 500 characters.")),
  price: z.string().trim().max(40, "Price can be at most 40 characters."),
  duration: z.string().trim().max(40, "Time can be at most 40 characters."),
})

export type ServiceCategory = {
  id: string
  label: string
  services: Service[]
}

/** Sample menu for a made-up salon. */
export const serviceCategories: ServiceCategory[] = [
  {
    id: "barber",
    label: "Barber Cuts",
    services: [
      {
        id: "barber-classic-haircut",
        title: "Classic haircut",
        description: "Clippers and shears, finished with a neck shave.",
        price: "From $35",
        duration: "45 mins",
        stylistId: "stylist2",
        defaultImage: "/sample/barber-classic-haircut.svg",
      },
      {
        id: "barber-skin-fade",
        title: "Skin fade",
        description: "Any style of fade. Line-up included.",
        price: "From $40",
        duration: "50 mins",
        stylistId: "stylist2",
        defaultImage: "/sample/barber-skin-fade.svg",
      },
      {
        id: "barber-beard-trim",
        title: "Beard trim",
        description: "Shaped with clippers and a straight razor.",
        price: "$20",
        duration: "20 mins",
        stylistId: "stylist2",
        defaultImage: "/sample/barber-beard-trim.svg",
      },
      {
        id: "barber-kids-haircut",
        title: "Kids haircut",
        description: "For children 12 and under.",
        price: "$25",
        duration: "30 mins",
        stylistId: "stylist2",
        defaultImage: "/sample/barber-kids-haircut.svg",
      },
    ],
  },
  {
    id: "hair",
    label: "Hair",
    services: [
      {
        id: "hair-cut-and-style",
        title: "Cut and style",
        description: "Wash, cut and blow-dry.",
        price: "From $55",
        duration: "1 hr",
        stylistId: "stylist1",
        defaultImage: "/sample/hair-cut-and-style.svg",
      },
      {
        id: "hair-full-color",
        title: "Full color",
        description: "One color from root to tip. Includes a toner.",
        price: "From $110",
        duration: "2 hrs",
        stylistId: "stylist1",
        defaultImage: "/sample/hair-full-color.svg",
      },
      {
        id: "hair-highlights",
        title: "Highlights",
        description: "Partial or full foil highlights.",
        price: "From $140",
        duration: "2 hrs 30 mins",
        stylistId: "stylist1",
        defaultImage: "/sample/hair-highlights.svg",
      },
    ],
  },
  {
    id: "nails",
    label: "Nails",
    services: [
      {
        id: "nails-gel-manicure",
        title: "Gel manicure",
        description: "Shaping, cuticle care and gel polish.",
        price: "$40",
        duration: "45 mins",
        stylistId: "stylist3",
        defaultImage: "/sample/nails-gel-manicure.svg",
      },
      {
        id: "nails-spa-pedicure",
        title: "Spa pedicure",
        description: "Soak, scrub, massage and polish.",
        price: "$50",
        duration: "1 hr",
        stylistId: "stylist3",
        defaultImage: "/sample/nails-spa-pedicure.svg",
      },
      {
        id: "nails-nail-art",
        title: "Nail art",
        description: "Priced by design. Bring a picture.",
        price: "From $15",
        duration: "30 mins",
        stylistId: "stylist3",
        defaultImage: "/sample/nails-nail-art.svg",
      },
    ],
  },
  {
    id: "lashes",
    label: "Lashes and Waxing",
    services: [
      {
        id: "lashes-classic-lash-set",
        title: "Classic lash set",
        description: "One extension per natural lash.",
        price: "$120",
        duration: "2 hrs",
        stylistId: "stylist4",
        defaultImage: "/sample/lashes-classic-lash-set.svg",
      },
      {
        id: "lashes-lash-lift",
        title: "Lash lift",
        description: "Lift and tint, lasts six to eight weeks.",
        price: "$75",
        duration: "1 hr",
        stylistId: "stylist4",
        defaultImage: "/sample/lashes-lash-lift.svg",
      },
      {
        id: "lashes-brow-wax",
        title: "Brow wax",
        description: "Shape and tidy.",
        price: "$18",
        duration: "15 mins",
        stylistId: "stylist4",
        defaultImage: "/sample/lashes-brow-wax.svg",
      },
    ],
  },
]
