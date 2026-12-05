"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/password-input"
import { Label } from "@/components/ui/label"
// import { Separator } from "@/components/ui/separator"
// Google sign-in disabled for now — re-enable these imports along with the button below.
// import { GoogleAuthProvider, signInWithPopup, signOut } from "firebase/auth"
import { FirebaseError } from "firebase/app"
// import { firebaseAuth } from "@/lib/firebase"
import { api, ApiError, type Workspace } from "@/lib/api"

function authMessage(e: unknown) {
  const code = e instanceof FirebaseError ? e.code : ""
  if (code.includes("popup-closed")) return ""
  return e instanceof Error ? e.message : "Something went wrong."
}

// Google sign-in disabled for now.
// function GoogleIcon() {
//   return (
//     <svg viewBox="0 0 24 24" className="size-4"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.84 14.1A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.94l3.66-2.84z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z"/></svg>
//   )
// }

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [info, setInfo] = useState("")
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [code, setCode] = useState("")
  const [needCode, setNeedCode] = useState(false) // 2FA is on for this account
  const isSignup = mode === "signup"

  // Invite links pass ?email= so the invitee signs in with the right address.
  useEffect(() => {
    const e = new URLSearchParams(window.location.search).get("email")
    if (e) setEmail(e)
  }, [])

  // Route to the workspace once the session cookie is set.
  async function route() {
    const next = new URLSearchParams(window.location.search).get("next")
    if (next?.startsWith("/") && !next.startsWith("//")) return router.push(next)
    const { workspaces } = await api<{ workspaces: Workspace[] }>("/me")
    router.push(workspaces.length ? `/crm/${workspaces[0].slug}` : "/crm/new")
  }

  async function run(fn: () => Promise<unknown>) {
    setError("")
    setLoading(true)
    try {
      await fn()
      await route()
    } catch (e) {
      if (e instanceof ApiError && e.data.twoFactor) {
        // Show the code box; a wrong code keeps it open with the message.
        if (needCode) setError(e.message)
        setNeedCode(true)
      } else setError(authMessage(e))
      setLoading(false)
    }
  }

  // Google sign-in disabled for now.
  // function google() {
  //   const provider = new GoogleAuthProvider()
  //   provider.setCustomParameters({ prompt: "select_account" })
  //   // Google via Firebase: exchange the ID token for our httpOnly session cookie.
  //   run(async () => {
  //     const { user } = await signInWithPopup(firebaseAuth, provider)
  //     const idToken = await user.getIdToken(true)
  //     await api("/auth/session", { method: "POST", body: { idToken, name, code } })
  //     await signOut(firebaseAuth)
  //   })
  // }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    run(() =>
      isSignup
        ? api("/auth/register", { method: "POST", body: { name, email, password } })
        : api("/auth/login", { method: "POST", body: { email, password, code } }),
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="space-y-1">
        <h1 className="font-display text-3xl font-bold tracking-tight">{isSignup ? "Create your account" : "Welcome back"}</h1>
        <p className="text-sm text-muted-foreground">
          {isSignup ? "Create your OmniOFM CRM account." : "Log in to your OmniOFM CRM workspace"}
        </p>
      </div>

      {/* Google sign-in disabled for now.
      <Button variant="outline" className="w-full" onClick={google} disabled={loading}>
        <GoogleIcon /> Continue with Google
      </Button>

      <div className="flex items-center gap-3 text-xs uppercase text-muted-foreground">
        <Separator className="flex-1" /> or <Separator className="flex-1" />
      </div>
      */}

      <form onSubmit={submit} className="grid gap-4">
        {isSignup && (
          <div className="grid gap-2">
            <Label htmlFor="name">Full name</Label>
            <Input id="name" placeholder="Jane Doe" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        )}
        <div className="grid gap-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" placeholder="you@agency.com" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="grid gap-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            {!isSignup && <Link href="/forgot-password" className="text-xs text-muted-foreground underline-offset-4 hover:underline">Forgot password?</Link>}
          </div>
          <PasswordInput id="password" placeholder={isSignup ? "At least 8 characters" : ""} minLength={isSignup ? 8 : undefined} required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {needCode && (
          <div className="grid gap-2">
            <Label htmlFor="code">Authentication code</Label>
            <Input id="code" inputMode="numeric" autoComplete="one-time-code" autoFocus placeholder="6-digit code" maxLength={7} required
              value={code} onChange={(e) => setCode(e.target.value)} />
            <p className="text-xs text-muted-foreground">Open your authenticator app and enter the code for OmniOFM CRM.</p>
          </div>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        {info && <p className="text-sm text-muted-foreground">{info}</p>}
        <Button type="submit" className="w-full bg-brand text-brand-foreground hover:bg-brand/90" disabled={loading}>
          {loading && <Loader2 className="animate-spin" />}
          {isSignup ? "Create account" : "Log in"}
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        {isSignup ? "Already have an account? " : "Don't have an account? "}
        <Link href={isSignup ? "/login" : "/signup"} className="font-medium text-foreground underline-offset-4 hover:underline">
          {isSignup ? "Log in" : "Sign up"}
        </Link>
      </p>
      {isSignup && (
        <p className="text-center text-xs text-muted-foreground">
          By continuing you agree to our <a href="#" className="underline">Terms</a> and <a href="#" className="underline">Privacy Policy</a>.
        </p>
      )}
    </div>
  )
}
