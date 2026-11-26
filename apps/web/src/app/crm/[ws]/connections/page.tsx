"use client"

import { useCallback, useEffect, useState } from "react"
import { Loader2, RefreshCw } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { PageBody, PageHeader } from "@/components/page-header"
import { useWorkspace } from "@/components/workspace-provider"
import { api, roleRank } from "@/lib/api"
import { cn } from "@/lib/utils"

type Conn = {
  id: string; provider: "fanvue" | "omniofm_chatbot" | "webhook_bot"; authMethod: string; mode: string; label: string; baseUrl: string
  status: "connected" | "error" | "disabled"; lastError: string; lastSyncedAt: string | null; creators: number
}
type ConnResp = { connections: Conn[]; fanvueConfigured: boolean; chatbotConfigured: boolean }
type Settings = Record<string, unknown> & { autoSyncCreators: boolean }

const statusStyle: Record<string, string> = {
  connected: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  error: "bg-red-500/10 text-red-700 dark:text-red-300",
  disabled: "bg-muted text-muted-foreground",
  none: "bg-muted text-muted-foreground",
  soon: "bg-muted text-muted-foreground",
}
const statusText: Record<string, string> = { connected: "Connected", error: "Error", disabled: "Disabled", none: "Not connected", soon: "Coming soon" }

const errorText: Record<string, string> = {
  fanvue_denied: "Fanvue connection was cancelled.",
  chatbot_denied: "Chatbot connection was cancelled.",
  chatbot_signature: "Chatbot link could not be verified. Please try again.",
  chatbot_provision: "Chatbot approved the link but could not be updated. Please try again.",
  fanvue_token: "Fanvue did not accept the login. Check the redirect URL in the Fanvue app.",
  fanvue_profile: "Connected, but could not read the Fanvue profile.",
  oauth_expired: "The connect link expired. Try again.",
}

const comingSoon = [
  { group: "More creator platforms", items: [
    { name: "Stacked", desc: "DMs, PPV & earnings for Stacked creators", method: "OAuth / API key" },
    { name: "Telegram", desc: "Inbound-first DM funnel & VIP bots", method: "Bot token" },
    { name: "OnlyFans", desc: "Approved vendor bridge (pending vendor selection)", method: "Vendor API" },
  ]},
  { group: "Ops, media & traffic", items: [
    { name: "Agency QC", desc: "Chatter shifts, HQ hours, QA scores", method: "Service token" },
    { name: "Intro follow-ups", desc: "New subscriber follow-up status", method: "Webhook" },
    { name: "NiRepurpose Pro", desc: "Push cleaned assets to the vault", method: "API key" },
    { name: "USA Phones / Proxies", desc: "Account health and traffic attribution", method: "API key" },
  ]},
]

const ago = (s: string | null) => {
  if (!s) return ""
  const m = Math.round((Date.now() - new Date(s).getTime()) / 60000)
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`
}

function Row({ name, desc, method, account, synced, status, error, children }: {
  name: string; desc: string; method: string; account?: string; synced?: string; status: string; error?: string; children?: React.ReactNode
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-background font-display text-sm font-bold">{name[0]}</div>
      <div className="min-w-0 flex-1 basis-48">
        <div className="text-sm font-medium">{name}</div>
        <div className="truncate text-xs text-muted-foreground">{desc}</div>
        {error && <div className="truncate text-xs text-destructive">{error}</div>}
      </div>
      <div className="hidden w-32 text-xs text-muted-foreground md:block">{method}</div>
      <div className="hidden w-44 text-xs text-muted-foreground lg:block">{account || "—"}{synced && <div>Synced {synced}</div>}</div>
      <Badge variant="secondary" className={cn("w-28 justify-center border-0", statusStyle[status])}>{statusText[status]}</Badge>
      <div className="flex w-44 justify-end gap-1">{children}</div>
    </li>
  )
}

function WebhookSheet({ onSave }: { onSave: (v: { label: string; url: string; secret: string }) => Promise<boolean> }) {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState({ label: "", url: "", secret: "" })
  const [busy, setBusy] = useState(false)
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild><Button size="sm" className="h-7 text-xs">Connect</Button></SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Connect external chatbot</SheetTitle>
          <SheetDescription>We send a signed test ping (X-Omni-Signature) to your endpoint.</SheetDescription>
        </SheetHeader>
        <div className="grid gap-4 px-4">
          <div className="grid gap-2"><Label>Name</Label><Input placeholder="My bot" value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} /></div>
          <div className="grid gap-2"><Label>Endpoint URL</Label><Input placeholder="https://your-bot.com/webhook" value={v.url} onChange={(e) => setV({ ...v, url: e.target.value })} /></div>
          <div className="grid gap-2"><Label>Signing secret (16+ characters)</Label><Input type="password" value={v.secret} onChange={(e) => setV({ ...v, secret: e.target.value })} /></div>
          <p className="text-xs text-muted-foreground">Secrets are encrypted at rest (AES-256-GCM) and never shown again.</p>
        </div>
        <SheetFooter>
          <Button disabled={busy} onClick={async () => {
            setBusy(true)
            if (await onSave(v)) { setOpen(false); setV({ label: "", url: "", secret: "" }) }
            setBusy(false)
          }}>{busy && <Loader2 className="animate-spin" />} Save connection</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

export default function ConnectionsPage() {
  const { workspace } = useWorkspace()
  const demo = workspace.id === "demo"
  const isAdmin = roleRank[workspace.role] >= roleRank.admin
  const base = `/w/${workspace.slug}`
  const [data, setData] = useState<ConnResp | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [busy, setBusy] = useState("")

  const load = useCallback(() => {
    if (demo || !isAdmin) return
    api<ConnResp>(`${base}/connections`).then(setData).catch((e) => toast.error(e.message))
    api<Settings>(`${base}/settings`).then(setSettings).catch(() => {})
  }, [base, demo, isAdmin])

  useEffect(load, [load])

  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    if (q.get("connected") === "fanvue") toast.success("Fanvue connected. Creators are syncing now.")
    if (q.get("connected") === "chatbot") toast.success("OmniOFM Chatbot connected.")
    const err = q.get("error")
    if (err) toast.error(errorText[err] ?? "Connection failed.")
    if (q.toString()) window.history.replaceState(null, "", window.location.pathname)
  }, [])

  async function run(key: string, fn: () => Promise<unknown>, ok?: string) {
    setBusy(key)
    try {
      await fn()
      if (ok) toast.success(ok)
      load()
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong")
      return false
    } finally {
      setBusy("")
    }
  }

  async function connectFanvue() {
    setBusy("fanvue")
    try {
      const { url } = await api<{ url: string }>(`${base}/connections/fanvue/start`)
      window.location.href = url
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not start Fanvue connect")
      setBusy("")
    }
  }

  if (demo || !isAdmin) {
    return (
      <>
        <PageHeader title="Connections" description="Platforms, chatbots and services linked to this workspace" />
        <PageBody>
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            {demo ? "Create your own workspace to connect Fanvue and chatbots." : "Only admins can manage connections."}
          </p>
        </PageBody>
      </>
    )
  }

  const conns = data?.connections ?? []
  const fanvue = conns.filter((c) => c.provider === "fanvue")
  const chatbot = conns.find((c) => c.provider === "omniofm_chatbot")
  const hooks = conns.filter((c) => c.provider === "webhook_bot")

  const actions = (c: Conn, syncLabel = "Sync now") => (
    <>
      <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!!busy}
        onClick={() => run(c.id, () => api(`${base}/connections/${c.id}/sync`, { method: "POST" }), "Synced")}>
        {busy === c.id ? <Loader2 className="animate-spin" /> : <RefreshCw />} {syncLabel}
      </Button>
      <Button size="sm" variant="ghost" className="h-7 text-xs text-destructive" disabled={!!busy}
        onClick={() => confirm(`Disconnect ${c.label}? Synced creators and chats from it are removed.`) &&
          run(c.id, () => api(`${base}/connections/${c.id}`, { method: "DELETE" }), "Disconnected")}>
        Disconnect
      </Button>
    </>
  )

  return (
    <>
      <PageHeader title="Connections" description="Platforms, chatbots and services linked to this workspace" />
      <PageBody>
        {settings && (
          <Card className="flex flex-row items-center justify-between gap-4 px-4 py-3">
            <div>
              <div className="text-sm font-medium">Auto-sync new agency creators</div>
              <div className="text-xs text-muted-foreground">When your agency adds a creator on Fanvue, add them to the CRM automatically.</div>
            </div>
            <Switch checked={settings.autoSyncCreators} onCheckedChange={(v) => {
              const next = { ...settings, autoSyncCreators: v }
              setSettings(next)
              api(`${base}/settings`, { method: "PUT", body: next })
                .then(() => toast(v ? "Auto-sync enabled" : "Auto-sync paused"))
                .catch((e) => { toast.error(e.message); setSettings(settings) })
            }} />
          </Card>
        )}

        {!data ? (
          <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />
        ) : (
          <>
            <Card className="gap-0 py-0">
              <div className="border-b bg-muted/40 px-4 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Creator platforms</div>
              <ul className="divide-y">
                {fanvue.map((c) => (
                  <Row key={c.id} name="Fanvue" desc={c.mode === "agency" ? "Agency login — all creators sync automatically" : "Solo creator account"}
                    method="OAuth 2.0" account={`${c.label} (${c.creators} creator${c.creators === 1 ? "" : "s"})`} synced={ago(c.lastSyncedAt)}
                    status={c.status} error={c.lastError}>
                    {actions(c)}
                  </Row>
                ))}
                <Row name={fanvue.length ? "Fanvue (another account)" : "Fanvue"}
                  desc={workspace.kind === "agency" ? "Sign in once with your agency login to sync all creators" : "Connect your creator account"}
                  method="OAuth 2.0" status={data.fanvueConfigured ? "none" : "disabled"}
                  error={data.fanvueConfigured ? "" : "Fanvue is not configured on this server"}>
                  <Button size="sm" className="h-7 text-xs" disabled={!data.fanvueConfigured || !!busy} onClick={connectFanvue}>
                    {busy === "fanvue" && <Loader2 className="animate-spin" />} Connect
                  </Button>
                </Row>
              </ul>
            </Card>

            <Card className="gap-0 py-0">
              <div className="border-b bg-muted/40 px-4 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Chat automation</div>
              <ul className="divide-y">
                {chatbot ? (
                  <Row name="OmniOFM Chatbot" desc="AI auto-replies, kill rules, handoffs & credits" method="Service token"
                    account="Workspace linked" synced={ago(chatbot.lastSyncedAt)} status={chatbot.status} error={chatbot.lastError}>
                    {actions(chatbot, "Reconnect")}
                  </Row>
                ) : (
                  <Row name="OmniOFM Chatbot" desc="AI auto-replies, kill rules, handoffs & credits" method="Service token"
                    status={data.chatbotConfigured ? "none" : "disabled"} error={data.chatbotConfigured ? "" : "Chatbot link is not configured on this server"}>
                    <Button size="sm" className="h-7 text-xs" disabled={!data.chatbotConfigured || !!busy}
                      onClick={() => run("chatbot", async () => { window.location.href = (await api<{ url: string }>(`${base}/connections/chatbot/start`)).url }, "Opening OmniOFM Chatbot…")}>
                      {busy === "chatbot" && <Loader2 className="animate-spin" />} Connect
                    </Button>
                  </Row>
                )}
                {hooks.map((c) => (
                  <Row key={c.id} name={c.label} desc={c.baseUrl} method="Webhook" synced={ago(c.lastSyncedAt)} status={c.status} error={c.lastError}>
                    {actions(c, "Test")}
                  </Row>
                ))}
                <Row name="External chatbot" desc="Plug in any third-party bot via a signed webhook" method="Webhook" status="none">
                  <WebhookSheet onSave={(v) => run("hook", () => api(`${base}/connections/webhook`, { method: "POST", body: v }), "Chatbot connected")} />
                </Row>
              </ul>
            </Card>

            {comingSoon.map((g) => (
              <Card key={g.group} className="gap-0 py-0">
                <div className="border-b bg-muted/40 px-4 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">{g.group}</div>
                <ul className="divide-y">
                  {g.items.map((c) => (
                    <Row key={c.name} {...c} status="soon"><span className="text-xs text-muted-foreground">Not available yet</span></Row>
                  ))}
                </ul>
              </Card>
            ))}
          </>
        )}
      </PageBody>
    </>
  )
}
