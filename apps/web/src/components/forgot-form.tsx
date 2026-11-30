"use client"

import Link from "next/link"
import { useState } from "react"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/password-input"
import { Label } from "@/components/ui/label"
import { api } from "@/lib/api"

export function ForgotForm({ mode }: { mode: "forgot" | "reset" }) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [done, setDone] = useState(false)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const isReset = mode === "reset"

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError("")
    setLoading(true)
    try {
      if (isReset) {
        const token = new URLSearchParams(window.location.search).get("token") ?? ""
        await api("/auth/reset", { method: "POST", body: { token, password } })
      } else {
        await api("/auth/forgot", { method: "POST", body: { email } })
      }
      setDone(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.")
    }
    setLoading(false)
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="space-y-1">
        <h1 className="font-display text-3xl font-bold tracking-tight">{isReset ? "Set a new password" : "Forgot your password?"}</h1>
        <p className="text-sm text-muted-foreground">
          {isReset ? "Choose a new password for your account." : "Enter your email and we'll send you a reset link."}
        </p>
      </div>

      {done ? (
        <p className="text-sm text-muted-foreground">
          {isReset ? "Password updated. You can now log in." : "If that email has an account, a reset link is on its way. Check your inbox."}
        </p>
      ) : (
        <form onSubmit={submit} className="grid gap-4">
          {isReset ? (
            <div className="grid gap-2">
              <Label htmlFor="password">New password</Label>
              <PasswordInput id="password" placeholder="At least 8 characters" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
          ) : (
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" placeholder="you@agency.com" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full bg-brand text-brand-foreground hover:bg-brand/90" disabled={loading}>
            {loading && <Loader2 className="animate-spin" />}
            {isReset ? "Update password" : "Send reset link"}
          </Button>
        </form>
      )}

      <p className="text-center text-sm text-muted-foreground">
        <Link href="/login" className="font-medium text-foreground underline-offset-4 hover:underline">Back to log in</Link>
      </p>
    </div>
  )
}
