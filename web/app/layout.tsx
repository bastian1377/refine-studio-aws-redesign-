import type { Metadata } from "next"
import { SALON_NAME } from "@/lib/salon"
import "./globals.css"

export const metadata: Metadata = {
  title: SALON_NAME,
  description: "A demo salon website running on AWS serverless services.",
  robots: { index: false, follow: false }, // A made-up business should not turn up in search results
  icons: "/sample/logo.svg",
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
