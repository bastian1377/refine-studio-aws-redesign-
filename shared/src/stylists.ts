import { z } from "zod"

export type Stylist = {
  id: string
  name: string
  role: string | null
  bio: string | null
  phone: string | null
  booking_url: string | null
  booking_platform: string | null
}

/** Made-up people. The stack loads them into DynamoDB when it is first created. */
export const defaultStylists: Stylist[] = [
  {
    id: "stylist1",
    name: "Ana Example",
    role: "Senior Stylist",
    bio: "Haircuts, color and styling",
    phone: "(555) 555-0101",
    booking_url: "https://example.com/book/ana",
    booking_platform: null,
  },
  {
    id: "stylist2",
    name: "Ben Sample",
    role: "Barber",
    bio: "Fades, beard trims, kids haircuts",
    phone: "(555) 555-0102",
    booking_url: "https://example.com/book/ben",
    booking_platform: "Example Booking",
  },
  {
    id: "stylist3",
    name: "Cleo Demo",
    role: "Nail Technician",
    bio: "Manicures, pedicures, nail art",
    phone: null,
    booking_url: "https://example.com/book/cleo",
    booking_platform: "Example Booking",
  },
  {
    id: "stylist4",
    name: "Dani Placeholder",
    role: "Lash Artist",
    bio: "Lash extensions, lifts and waxing",
    phone: "(555) 555-0104",
    booking_url: null,
    booking_platform: null,
  },
]

/** Pictures that ship with the site, used until the owner uploads one. */
export const defaultStylistPhotos: Record<string, string> = Object.fromEntries(
  defaultStylists.map(({ id }) => [id, `/sample/${id}.svg`]),
)

export function isHttpsUrl(value: string) {
  if (/\s/.test(value) || !value.startsWith("https://")) return false
  try {
    const url = new URL(value)
    return url.protocol === "https:" && url.hostname.includes(".") && !url.username && !url.password
  } catch {
    return false
  }
}

export function bookingLabel(platform: string | null) {
  return platform ? `Book on ${platform}` : "Book Now"
}

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} can be at most ${max} characters.`)
    .transform((value) => value || null)

export const stylistSchema = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(80, "Name can be at most 80 characters."),
  role: optionalText(80, "Role"),
  bio: optionalText(500, "Bio"),
  phone: z
    .string()
    .trim()
    .refine(
      (value) =>
        value === "" || (/^[0-9+() .-]{7,25}$/.test(value) && value.replace(/\D/g, "").length >= 7),
      "Enter a valid phone number, such as (432) 555-0100, or leave it blank.",
    )
    .transform((value) => value || null),
  booking_url: z
    .string()
    .trim()
    // Phone keyboards may capitalize the first letter
    .transform((value) => value.replace(/^https:\/\//i, "https://"))
    .pipe(
      z
        .string()
        .max(2000, "Booking link is too long.")
        .refine(
          (value) => value === "" || isHttpsUrl(value),
          "Enter a full link that starts with https://, or leave it blank.",
        ),
    )
    .transform((value) => value || null),
  booking_platform: optionalText(40, "Booking platform"),
})
