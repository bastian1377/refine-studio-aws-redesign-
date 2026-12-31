"use client"

import { createContext, useCallback, useContext, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import type { StoredContent } from "@marigold/shared"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { loadContent } from "@/lib/admin-api"
import { signOut } from "@/lib/auth"

const ContentContext = createContext<{
  content: StoredContent
  reload: () => Promise<void>
  /** Sends the visitor back to the login page and says why. */
  leave: (problem?: string) => void
} | null>(null)

/**
 * Loads what the dashboard edits. Anyone can download the dashboard's empty shell, because it is a
 * plain file. What protects it is the API, which refuses to read or change anything without a login.
 */
export function ContentProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const [content, setContent] = useState<StoredContent | null>(null)
  const [failed, setFailed] = useState(false)

  const leave = useCallback(
    (problem?: string) => {
      signOut(problem)
      router.replace("/admin/login/")
    },
    [router],
  )

  const reload = useCallback(async () => {
    setFailed(false)
    try {
      const reply = await loadContent()
      if (reply.ok) setContent(reply.data)
      else if (reply.expired) leave()
      else throw new Error(reply.error)
    } catch (error) {
      console.error("Could not load the dashboard", error)
      setFailed(true)
    }
  }, [leave])

  useEffect(() => void reload(), [reload])

  if (failed) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <h1 className="text-xl font-semibold">The dashboard could not load</h1>
        <p className="mt-2 text-muted-foreground">Your website is still up. Try again in a moment.</p>
        <Button className="mt-6" onClick={reload}>
          Try again
        </Button>
      </div>
    )
  }
  if (!content) return <Loading />
  return <ContentContext.Provider value={{ content, reload, leave }}>{children}</ContentContext.Provider>
}

export function useContent() {
  const context = useContext(ContentContext)
  if (!context) throw new Error("useContent must be used within a ContentProvider")
  return context
}

function Loading() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="mt-3 h-4 w-72 max-w-full" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="h-64" />
        ))}
      </div>
    </div>
  )
}
