"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Building2, Check, Plug, Users, X } from "lucide-react"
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

const platforms = [
  { name: "Fanvue", method: "Agency or Solo OAuth", soon: false },
  { name: "OmniOFM Chatbot", method: "Auto-sync roster & bot kill rules (optional)", soon: false },
  { name: "Stacked", method: "OAuth / API key", soon: false },
  { name: "Telegram", method: "Bot token", soon: false },
  { name: "OnlyFans", method: "Vendor API", soon: true },
]

export default function NewWorkspace() {
  const router = useRouter()
  const [step, setStep] = useState(0)
  const [mode, setMode] = useState<"agency" | "creator">("agency")
  const [connected, setConnected] = useState<string[]>([])
  const [invites, setInvites] = useState<{ email: string; role: string }[]>([])
  const [email, setEmail] = useState("")
  const [role, setRole] = useState("chatter")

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
                {platforms.map((p) => {
                  const on = connected.includes(p.name)
                  return (
                    <div key={p.name} className="flex items-center justify-between rounded-lg border p-4">
                      <div className="flex items-center gap-3">
                        <div className="flex size-10 items-center justify-center rounded-md bg-muted font-semibold">{p.name[0]}</div>
                        <div><div className="font-medium">{p.name}</div><div className="text-xs text-muted-foreground">{p.method}</div></div>
                      </div>
                      {p.soon ? <Badge variant="secondary">Coming soon</Badge> : on ? (
                        <Badge className="bg-emerald-600"><Check /> Connected</Badge>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => setConnected([...connected, p.name])}>Connect</Button>
                      )}
                    </div>
                  )
                })}
              </CardContent>
            </>
          )}
          {step === 2 && (
            <>
              <CardHeader>
                <CardTitle>Add logins &amp; invite your team</CardTitle>
                <CardDescription>Assign Owner, Admin, Management, or Chatter roles. Chatters only see assigned creators.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4">
                <form
                  className="flex gap-2"
                  onSubmit={(e) => { e.preventDefault(); if (email) { setInvites([...invites, { email, role }]); setEmail("") } }}
                >
                  <Input type="email" placeholder="chatter@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                  <Select value={role} onValueChange={setRole}>
                    <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="admin">Admin</SelectItem>
                      <SelectItem value="manager">Manager</SelectItem>
                      <SelectItem value="chatter">Chatter</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button type="submit">Add</Button>
                </form>
                {invites.length === 0 ? (
                  <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">No invites yet</p>
                ) : (
                  <div className="divide-y rounded-lg border">
                    {invites.map((i, idx) => (
                      <div key={idx} className="flex items-center justify-between px-4 py-2 text-sm">
                        <span>{i.email}</span>
                        <div className="flex items-center gap-2">
                          <Badge variant="secondary" className="capitalize">{i.role}</Badge>
                          <Button size="icon" variant="ghost" className="size-7" onClick={() => setInvites(invites.filter((_, j) => j !== idx))}><X /></Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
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
