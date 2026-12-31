import Link from "next/link"
import { LoginForm } from "@/components/admin/login-form"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { SALON_NAME } from "@/lib/salon"

export default function LoginPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-muted/50 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <h1>
            <CardTitle>{SALON_NAME} dashboard</CardTitle>
          </h1>
          <CardDescription>Log in to manage photos and stylists.</CardDescription>
        </CardHeader>
        <CardContent>
          <LoginForm />
        </CardContent>
      </Card>
      <Link href="/" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        Back to the website
      </Link>
    </main>
  )
}
