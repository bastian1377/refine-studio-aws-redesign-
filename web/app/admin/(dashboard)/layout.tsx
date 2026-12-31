"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { ExternalLink } from "lucide-react"
import { AdminNav } from "@/components/admin/admin-nav"
import { ContentProvider } from "@/components/admin/content-provider"
import { Button } from "@/components/ui/button"
import { signOut } from "@/lib/auth"
import { SALON_NAME } from "@/lib/salon"

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()

  return (
    <div className="min-h-screen bg-muted/50">
      <header className="sticky top-0 z-40 border-b bg-background">
        <div className="container flex flex-wrap items-center justify-between gap-x-6 px-4 md:px-8">
          <Link href="/admin" className="flex h-14 items-center text-lg font-semibold tracking-tight">
            {SALON_NAME}
          </Link>
          <div className="order-3 w-full sm:order-none sm:w-auto sm:flex-1">
            <AdminNav />
          </div>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" asChild>
              <a href="/" target="_blank" rel="noopener noreferrer">
                View site
                <ExternalLink aria-hidden="true" />
              </a>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                signOut()
                router.replace("/admin/login/")
              }}
            >
              Log out
            </Button>
          </div>
        </div>
      </header>
      <main className="container px-4 py-8 md:px-8">
        <ContentProvider>{children}</ContentProvider>
      </main>
    </div>
  )
}
