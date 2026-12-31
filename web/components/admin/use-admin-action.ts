"use client"

import { useState } from "react"
import { toast } from "sonner"
import { useContent } from "@/components/admin/content-provider"
import { PhotoError, type ActionResult } from "@/lib/admin-api"

/** Runs a dashboard action, tracks whether it is busy, and tells the owner how it went. */
export function useAdminAction() {
  const { reload, leave } = useContent()
  const [pending, setPending] = useState(false)

  async function run(work: () => Promise<ActionResult>, success: string): Promise<ActionResult> {
    setPending(true)
    try {
      const result = await work()
      if (!result.ok) {
        if (result.expired) leave(result.error)
        else toast.error(result.error)
        return result
      }
      await reload()
      if (result.warning) toast.warning(result.warning)
      else toast.success(success)
      return result
    } catch (error) {
      // Photo problems have messages meant for the owner. Anything else is a lost connection.
      const message =
        error instanceof PhotoError ? error.message : "Could not reach the website. Check your connection and try again."
      toast.error(message)
      return { ok: false, error: message }
    } finally {
      setPending(false)
    }
  }

  return { pending, run }
}
