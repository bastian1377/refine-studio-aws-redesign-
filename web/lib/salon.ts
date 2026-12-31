// A made-up salon. 555-01xx numbers and example.com are reserved for examples, so nobody gets contacted.
export const SALON_NAME = "Marigold Studio"
export const SALON_PHONE = "(555) 555-0100"
export const SALON_EMAIL = "hello@example.com"

export const SHOP_STREET = "100 Example Street"
export const SHOP_CITY = "Springfield"
export const SHOP_ADDRESS = `${SHOP_STREET}, ${SHOP_CITY}`

const destination = encodeURIComponent(SHOP_ADDRESS)
export const APPLE_MAPS_URL = `https://maps.apple.com/?daddr=${destination}&dirflg=d`
export const GOOGLE_MAPS_URL = `https://www.google.com/maps/dir/?api=1&destination=${destination}`
