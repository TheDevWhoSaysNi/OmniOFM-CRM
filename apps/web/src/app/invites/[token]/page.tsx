"use client"

import { use, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Logo } from "@/components/logo"
import { api, roleLabel, type User } from "@/lib/api"
import { initials } from "@/lib/utils"

type Invite = { workspaceName: string; email: string; role: string; invitedBy: string; status: string; expiresAt: string }

const closedText: Record<string, string> = {
  accepted: "This invitation has already been accepted.",
  revoked: "This invitation was revoked. Ask your admin for a new one.",
  declined: "This invitation was declined.",
  expired: "This invitation has expired. Ask your admin to resend it.",
}

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const router = useRouter()
  const [invite, setInvite] = useState<Invite | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [state, setState] = useState<"loading" | "ready" | "missing" | "declined">("loading")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    Promise.all([
      api<Invite>(`/invites/${encodeURIComponent(token)}`),
      api<{ user: User }>("/me").then((r) => r.user).catch(() => null),
    ])
      .then(([inv, u]) => {
        setInvite(inv)
        setUser(u)
        setState("ready")
      })
      .catch(() => setState("missing"))
  }, [token])

  const here = `/invites/${token}`
  const authQuery = invite ? `?next=${encodeURIComponent(here)}&email=${encodeURIComponent(invite.email)}` : ""

  async function accept() {
    setBusy(true)
    setError("")
    try {
      const { slug } = await api<{ slug: string }>(`/invites/${encodeURIComponent(token)}/accept`, { method: "POST" })
      router.push(`/crm/${slug}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not accept")
      setBusy(false)
    }
  }

  async function decline() {
    setBusy(true)
    await api(`/invites/${encodeURIComponent(token)}/decline`, { method: "POST" }).catch(() => {})
    setState("declined")
  }

  async function switchAccount(to: "login" | "signup") {
    await api("/auth/logout", { method: "POST" }).catch(() => {})
    router.push(`/${to}${authQuery}`)
  }

  let body: React.ReactNode
  if (state === "loading") {
    body = <CardContent className="py-10"><Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" /></CardContent>
  } else if (state === "missing" || !invite) {
    body = <CardHeader><CardTitle>Invitation not found</CardTitle><CardDescription>This link is invalid or was replaced by a newer one.</CardDescription></CardHeader>
  } else if (state === "declined") {
    body = <CardHeader><CardTitle>Invitation declined</CardTitle><CardDescription>You can close this page.</CardDescription></CardHeader>
  } else {
    const closed = invite.status !== "pending"
    const sameEmail = user && user.email.toLowerCase() === invite.email.toLowerCase()
    body = (
      <>
        <CardHeader className="items-center">
          <Avatar className="mx-auto size-14"><AvatarFallback>{initials(invite.workspaceName)}</AvatarFallback></Avatar>
          <CardTitle className="pt-2">Join {invite.workspaceName}</CardTitle>
          <CardDescription>
            {invite.invitedBy || "An admin"} invited <span className="font-medium text-foreground">{invite.email}</span> to join as{" "}
            <Badge variant="secondary">{roleLabel[invite.role]}</Badge>
          </CardDescription>
        </CardHeader>
        {closed ? (
          <CardContent className="text-sm text-muted-foreground">{closedText[invite.status]}</CardContent>
        ) : !user ? (
          <CardFooter className="flex-col gap-2">
            <Button className="w-full" asChild><Link href={`/signup${authQuery}`}>Create account to accept</Link></Button>
            <Button className="w-full" variant="outline" asChild><Link href={`/login${authQuery}`}>I already have an account</Link></Button>
            <Button className="w-full" variant="ghost" onClick={decline} disabled={busy}>Decline</Button>
          </CardFooter>
        ) : !sameEmail ? (
          <>
            <CardContent className="text-sm text-muted-foreground">
              You&apos;re signed in as <span className="font-medium text-foreground">{user.email}</span>. This invitation is for {invite.email}.
            </CardContent>
            <CardFooter className="flex-col gap-2">
              <Button className="w-full" onClick={() => switchAccount("login")}>Sign in as {invite.email}</Button>
              <Button className="w-full" variant="ghost" onClick={() => switchAccount("signup")}>Create account for {invite.email}</Button>
            </CardFooter>
          </>
        ) : !user.emailVerified ? (
          <>
            <CardContent className="text-sm text-muted-foreground">
              Verify your email first: open the verification link we sent to {invite.email}, then sign in again.
            </CardContent>
            <CardFooter className="flex-col gap-2">
              <Button className="w-full" onClick={() => switchAccount("login")}>I&apos;ve verified — sign in again</Button>
              <Button className="w-full" variant="ghost" disabled={busy} onClick={async () => {
                setBusy(true)
                try { await api("/auth/verify/send", { method: "POST" }); toast.success("Verification email sent. Check your inbox.") }
                catch { toast.error("Could not send. Try again in a minute.") }
                setBusy(false)
              }}>Send the verification email again</Button>
            </CardFooter>
          </>
        ) : (
          <CardFooter className="flex-col gap-2">
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button className="w-full" onClick={accept} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Accept invitation</Button>
            <Button className="w-full" variant="ghost" onClick={decline} disabled={busy}>Decline</Button>
          </CardFooter>
        )}
      </>
    )
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-8 bg-muted/30 p-4">
      <Logo />
      <Card className="w-full max-w-md text-center">{body}</Card>
    </div>
  )
}
