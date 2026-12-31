"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { getToken, setNewPassword, signIn, takeLoginProblem } from "@/lib/auth"

export function LoginForm() {
  const router = useRouter()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  /** Set while a first login is waiting for the person to choose their own password. */
  const [challenge, setChallenge] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (getToken()) return router.replace("/admin/")
    const problem = takeLoginProblem()
    if (problem) setError(problem)
  }, [router])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    setError(null)
    const result = await (challenge ? setNewPassword(email, password, challenge) : signIn(email.trim(), password))
    if (result.status === "done") return router.replace("/admin/")
    if (result.status === "new-password") {
      setChallenge(result.session)
      setPassword("")
    } else setError(result.message)
    setPending(false)
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          type="email"
          autoComplete="username"
          required
          readOnly={challenge !== null}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">{challenge ? "Choose a new password" : "Password"}</Label>
        <Input
          key={challenge ? "new" : "current"}
          id="password"
          type="password"
          autoComplete={challenge ? "new-password" : "current-password"}
          autoFocus={challenge !== null}
          aria-describedby={challenge ? "password-help" : undefined}
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {challenge && (
          <p id="password-help" className="text-sm text-muted-foreground">
            At least 12 characters, with upper and lower case letters and a number.
          </p>
        )}
      </div>
      <Button type="submit" className="w-full" disabled={pending}>
        {pending && <Loader2 className="animate-spin" />}
        {pending ? "Logging in" : challenge ? "Save password and log in" : "Log in"}
      </Button>
    </form>
  )
}
