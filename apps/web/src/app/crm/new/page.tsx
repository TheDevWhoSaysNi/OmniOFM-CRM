"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Building2, Check, Copy, Loader2, Plug, Users } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Logo } from "@/components/logo"
import { cn } from "@/lib/utils"
import { api, ApiError, type Workspace } from "@/lib/api"

const steps = [
  { icon: Building2, title: "Workspace" },
  { icon: Plug, title: "Connect" },
  { icon: Users, title: "Invite team" },
]

type Conn = { id: string; provider: string; label: string; status: string; lastError: string; creators: number }
type ConnInfo = { connections: Conn[]; fanvueConfigured: boolean; chatbotConfigured: boolean }

const comingSoon = [
  { name: "Stacked", method: "OAuth / API key" },
  { name: "Telegram", method: "Bot token" },
  { name: "OnlyFans", method: "Vendor API" },
]

const oauthErrors: Record<string, string> = {
  fanvue_denied: "Fanvue sign-in was cancelled.",
  chatbot_denied: "Chatbot connection was cancelled.",
  chatbot_signature: "Chatbot link could not be verified. Please try again.",
  chatbot_provision: "Chatbot approved the link but could not be updated. Please try again.",
  fanvue_token: "Fanvue sign-in failed. Please try again.",
  fanvue_profile: "Could not read your Fanvue account. Please try again.",
  oauth_expired: "The Fanvue sign-in took too long. Please try again.",
}

export default function NewWorkspace() {
  const router = useRouter()
  const [step, setStep] = useState(0)
  const [mode, setMode] = useState<"agency" | "creator">("agency")
  const [conns, setConns] = useState<ConnInfo | null>(null)
  const [connBusy, setConnBusy] = useState("")
  const [invites, setInvites] = useState<{ email: string; role: string; link: string }[]>([])
  const [inviteError, setInviteError] = useState("")
  const [email, setEmail] = useState("")
  const [role, setRole] = useState("member")

  const [name, setName] = useState("")
  const [slug, setSlug] = useState("")
  const [slugEdited, setSlugEdited] = useState(false)
  const [created, setCreated] = useState<Workspace | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  const [touched, setTouched] = useState({ name: false, slug: false })
  const [slugCheck, setSlugCheck] = useState<{ slug: string; available: boolean; error?: string } | null>(null)

  // Name -> slug suggestion; typing in the URL field keeps dashes while you type.
  const toSlug = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)
  const cleanTyped = (v: string) => v.toLowerCase().replace(/[^a-z0-9-]/g, "").replace(/-{2,}/g, "-").slice(0, 40)

  const nameError = name.trim().length < 2 ? "Enter a workspace name (at least 2 characters)" : name.trim().length > 80 ? "Name is too long" : ""
  const slugLocalError =
    slug.length < 3 ? "URL must be at least 3 characters"
    : /^-|-$/.test(slug) ? "URL can't start or end with a dash"
    : ["new", "demo", "api", "admin", "login", "signup"].includes(slug) ? "That URL is reserved"
    : ""
  const slugError = slugLocalError || (slugCheck?.slug === slug && !slugCheck.available ? slugCheck.error ?? "That URL is taken" : "")
  const slugOk = !slugLocalError && slugCheck?.slug === slug && slugCheck.available
  const canCreate = !nameError && slugOk

  // Debounced availability check against the API.
  useEffect(() => {
    if (created || slugLocalError) return
    const t = setTimeout(() => {
      api<{ available: boolean; error?: string }>(`/workspaces/check?slug=${encodeURIComponent(slug)}`)
        .then((r) => setSlugCheck({ slug, ...r }))
        .catch(() => {})
    }, 350)
    return () => clearTimeout(t)
  }, [slug, slugLocalError, created])

  // Resume after Fanvue sign-in (or reload): /crm/new?ws=<slug>&step=1&connected=fanvue|error=...
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const err = q.get("error")
    if (err) toast.error(oauthErrors[err] ?? "Something went wrong.")
    if (q.get("connected") === "fanvue") toast.success("Fanvue connected. Your creators are syncing.")
    if (q.get("connected") === "chatbot") toast.success("OmniOFM Chatbot connected.")
    const ws = q.get("ws")
    if (!ws) return
    api<Workspace>(`/w/${encodeURIComponent(ws)}`)
      .then((w) => {
        setCreated(w)
        setName(w.name)
        setSlug(w.slug)
        setMode(w.kind)
        setStep(Math.min(2, Math.max(1, Number(q.get("step")) || 1)))
      })
      .catch(() => {})
  }, [])

  // Keep wizard progress in the URL so reload / browser Back from Fanvue resumes here.
  useEffect(() => {
    if (created) window.history.replaceState(null, "", `/crm/new?ws=${encodeURIComponent(created.slug)}&step=${step}`)
  }, [created, step])

  // Real connection status for the Connect step.
  useEffect(() => {
    if (!created || step !== 1) return
    const load = () => api<ConnInfo>(`/w/${created.slug}/connections`).then(setConns).catch(() => {})
    load()
    const t = setInterval(load, 5000) // creator count fills in as the first sync runs
    return () => clearInterval(t)
  }, [created, step])

  const fanvue = conns?.connections.find((c) => c.provider === "fanvue")
  const chatbot = conns?.connections.find((c) => c.provider === "omniofm_chatbot")

  async function connectFanvue() {
    setConnBusy("fanvue")
    try {
      const { url } = await api<{ url: string }>(`/w/${created!.slug}/connections/fanvue/start?return=setup`)
      window.location.href = url
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not start Fanvue sign-in")
      setConnBusy("")
    }
  }

  async function linkChatbot() {
    setConnBusy("chatbot")
    try {
      const { url } = await api<{ url: string }>(`/w/${created!.slug}/connections/chatbot/start?return=setup`)
      window.location.href = url
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not open the chatbot")
      setConnBusy("")
    }
  }

  async function sendInvite(e: React.FormEvent) {
    e.preventDefault()
    setInviteError("")
    setBusy(true)
    try {
      const r = await api<{ link: string }>(`/w/${created!.slug}/invites`, { method: "POST", body: { email, role } })
      setInvites((list) => [{ email: email.trim().toLowerCase(), role, link: r.link }, ...list])
      setEmail("")
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : "Could not create invite")
    } finally {
      setBusy(false)
    }
  }

  async function createWorkspace() {
    setTouched({ name: true, slug: true })
    if (!canCreate) return
    setError("")
    setBusy(true)
    try {
      const ws = await api<Workspace>("/workspaces", { method: "POST", body: { name, slug, kind: mode } })
      setCreated(ws)
      setStep(1)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return router.replace("/login?next=/crm/new")
      setError(e instanceof Error ? e.message : "Could not create workspace")
    } finally {
      setBusy(false)
    }
  }

  const next = () => {
    if (step === 0 && !created) return createWorkspace()
    if (step < 2) return setStep(step + 1)
    router.push(`/crm/${created!.slug}`)
  }

  return (
    <div className="flex min-h-screen flex-col bg-muted/30">
      <header className="flex h-16 items-center justify-between border-b bg-background px-6">
        <Logo />
        <span className="text-sm text-muted-foreground">Self-serve setup · Step {step + 1} of 3</span>
      </header>
      <div className="mx-auto w-full max-w-xl flex-1 px-4 py-10">
        <Progress value={((step + 1) / 3) * 100} className="mb-6" />
        <div className="mb-8 flex justify-between">
          {steps.map((s, i) => (
            <div key={s.title} className={cn("flex items-center gap-2 text-sm", i <= step ? "text-foreground" : "text-muted-foreground")}>
              <span className={cn("flex size-7 items-center justify-center rounded-full border", i < step && "bg-primary text-primary-foreground", i === step && "border-primary")}>
                {i < step ? <Check className="size-4" /> : <s.icon className="size-4" />}
              </span>
              {s.title}
            </div>
          ))}
        </div>

        <Card>
          {step === 0 && (
            <>
              <CardHeader>
                <CardTitle>Create your workspace</CardTitle>
                <CardDescription>Self-serve setup for agencies and solo creators. No manual approval needed.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="ws-name">Workspace name</Label>
                  <Input id="ws-name" placeholder="Suncoast Agency" value={name} maxLength={80} disabled={!!created} aria-invalid={touched.name && !!nameError}
                    onBlur={() => setTouched((t) => ({ ...t, name: true }))}
                    onChange={(e) => { setName(e.target.value); if (!slugEdited) setSlug(toSlug(e.target.value)) }} />
                  {touched.name && nameError && <p className="text-xs text-destructive">{nameError}</p>}
                </div>
                <div className="grid gap-2">
                  <Label>Workspace URL</Label>
                  <div className={cn("flex items-center rounded-md border pl-3 text-sm text-muted-foreground", (touched.slug || slug) && slugError && "border-destructive")}>
                    crm.omniofm.com/<Input className="border-0 shadow-none focus-visible:ring-0" placeholder="suncoast" value={slug} disabled={!!created}
                      onBlur={() => setTouched((t) => ({ ...t, slug: true }))}
                      onChange={(e) => { setSlugEdited(true); setSlug(cleanTyped(e.target.value)) }} />
                    {slugOk && !created && <Check className="mr-3 size-4 shrink-0 text-emerald-600" />}
                  </div>
                  {(touched.slug || slug.length > 0) && slugError
                    ? <p className="text-xs text-destructive">{slugError}</p>
                    : <p className="text-xs text-muted-foreground">{slugOk ? "Available. " : ""}Lowercase letters, numbers and dashes. Can&apos;t be changed later.</p>}
                </div>
                <div className="grid gap-2">
                  <Label>What best describes you?</Label>
                  <Select value={mode} disabled={!!created} onValueChange={(v) => setMode(v as "agency" | "creator")}>
                    <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="agency">Agency managing multiple creators</SelectItem>
                      <SelectItem value="creator">Solo creator (single account)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {error && <p className="text-sm text-destructive">{error}</p>}
              </CardContent>
            </>
          )}
          {step === 1 && (
            <>
              <CardHeader>
                <CardTitle>Connect platforms &amp; chatbot</CardTitle>
                <CardDescription>
                  {mode === "agency"
                    ? "Sign in once with your agency login — all creators sync automatically to CRM (and Chatbot if linked) without per-model OAuth."
                    : "Connect your creator account via OAuth. You can optionally link OmniOFM Chatbot or an external bot later."}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3">
                <div className="flex items-center justify-between gap-3 rounded-lg border p-4">
                  <div className="flex items-center gap-3">
                    <div className="flex size-10 items-center justify-center rounded-md bg-muted font-semibold">F</div>
                    <div>
                      <div className="font-medium">Fanvue</div>
                      <div className="text-xs text-muted-foreground">
                        {fanvue
                          ? fanvue.status === "error" ? fanvue.lastError || "Connection error"
                            : `${fanvue.label} · ${fanvue.creators} creator${fanvue.creators === 1 ? "" : "s"} synced`
                          : mode === "agency" ? "Agency login: all creators sync automatically" : "Sign in with your creator account"}
                      </div>
                    </div>
                  </div>
                  {fanvue && fanvue.status !== "error" ? (
                    <Badge className="bg-emerald-600"><Check /> Connected</Badge>
                  ) : conns && !conns.fanvueConfigured ? (
                    <Badge variant="secondary">Not configured</Badge>
                  ) : (
                    <Button size="sm" variant="outline" onClick={connectFanvue} disabled={!conns || connBusy !== ""}>
                      {connBusy === "fanvue" && <Loader2 className="animate-spin" />} {fanvue ? "Reconnect" : "Connect"}
                    </Button>
                  )}
                </div>
                <div className="flex items-center justify-between gap-3 rounded-lg border p-4">
                  <div className="flex items-center gap-3">
                    <div className="flex size-10 items-center justify-center rounded-md bg-muted font-semibold">O</div>
                    <div>
                      <div className="font-medium">OmniOFM Chatbot <span className="text-xs font-normal text-muted-foreground">(optional)</span></div>
                      <div className="text-xs text-muted-foreground">{chatbot?.status === "error" ? chatbot.lastError : "AI auto-replies with your bot-kill rules"}</div>
                    </div>
                  </div>
                  {chatbot && chatbot.status !== "error" ? (
                    <Badge className="bg-emerald-600"><Check /> Connected</Badge>
                  ) : conns && !conns.chatbotConfigured ? (
                    <Badge variant="secondary">Not configured</Badge>
                  ) : (
                    <Button size="sm" variant="outline" onClick={linkChatbot} disabled={!conns || connBusy !== ""}>
                      {connBusy === "chatbot" && <Loader2 className="animate-spin" />} {chatbot ? "Reconnect" : "Connect"}
                    </Button>
                  )}
                </div>
                {comingSoon.map((p) => (
                  <div key={p.name} className="flex items-center justify-between rounded-lg border p-4 opacity-60">
                    <div className="flex items-center gap-3">
                      <div className="flex size-10 items-center justify-center rounded-md bg-muted font-semibold">{p.name[0]}</div>
                      <div><div className="font-medium">{p.name}</div><div className="text-xs text-muted-foreground">{p.method}</div></div>
                    </div>
                    <Badge variant="secondary">Coming soon</Badge>
                  </div>
                ))}
                <p className="text-xs text-muted-foreground">You can also connect these later from Connections.</p>
              </CardContent>
            </>
          )}
          {step === 2 && (
            <>
              <CardHeader>
                <CardTitle>Add logins &amp; invite your team</CardTitle>
                <CardDescription>Invite Admins, Managers or Chatters. Chatters only see the creators you assign them.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4">
                <form className="flex gap-2" onSubmit={sendInvite}>
                  <Input type="email" required placeholder="chatter@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                  <Select value={role} onValueChange={setRole}>
                    <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="admin">Admin</SelectItem>
                      <SelectItem value="management">Management</SelectItem>
                      <SelectItem value="member">Member</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Invite</Button>
                </form>
                {inviteError && <p className="text-sm text-destructive">{inviteError}</p>}
                {invites.length === 0 ? (
                  <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">No invites yet. You can also invite people later from Team.</p>
                ) : (
                  <div className="divide-y rounded-lg border">
                    {invites.map((i) => (
                      <div key={i.link} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                        <span className="truncate">{i.email}</span>
                        <div className="flex shrink-0 items-center gap-2">
                          <Badge variant="secondary" className="capitalize">{i.role}</Badge>
                          <Button size="sm" variant="ghost" className="h-7" onClick={() => { navigator.clipboard.writeText(i.link); toast.success("Invite link copied") }}>
                            <Copy /> Copy link
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {invites.length > 0 && <p className="text-xs text-muted-foreground">Send each link to that person. Links work once, only for that email, and expire in 7 days.</p>}
              </CardContent>
            </>
          )}
          <CardFooter className="justify-between">
            <Button variant="ghost" onClick={() => setStep(step - 1)} disabled={step === 0}>Back</Button>
            <div className="flex gap-2">
              {step > 0 && <Button variant="ghost" onClick={next}>Skip</Button>}
              <Button onClick={next} disabled={busy || (step === 0 && !created && !canCreate)}>{step === 2 ? "Finish setup" : "Continue"}</Button>
            </div>
          </CardFooter>
        </Card>
      </div>
    </div>
  )
}
