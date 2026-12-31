"use client"

import { useEffect, useState } from "react"
import { buildSiteContent, defaultContent } from "@refinery/shared"
import { HomePage } from "@/components/home-page"

/**
 * The page is built with its default content, so it shows at once and works even when the API is
 * down. Then it asks the API for the owner's changes.
 */
export default function Page() {
  const [content, setContent] = useState(defaultContent)

  useEffect(() => {
    fetch("/api/content")
      .then((response) => {
        if (!response.ok) throw new Error(`The API answered ${response.status}`)
        return response.json()
      })
      .then((stored) => setContent(buildSiteContent(stored)))
      .catch((error) => console.error("Showing built-in content", error))
  }, [])

  return <HomePage content={content} />
}
