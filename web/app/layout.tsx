import type { Metadata } from "next"
import { SALON_NAME } from "@/lib/salon"
import "./globals.css"

export const metadata: Metadata = {
  title: SALON_NAME,
  description: "Hair, lash and beauty salon in Odessa, Texas.",
  robots: { index: false, follow: false }, // So this copy never competes with the real salon in search results
  icons: "/images/logo.jpg",
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
