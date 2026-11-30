"use client"

import { useCallback, useEffect, useState } from "react"
import { Loader2, Plus, Send, Trash2, Undo2 } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { PageBody, PageHeader } from "@/components/page-header"
import { useWorkspace } from "@/components/workspace-provider"
import { api, ApiError, roleRank } from "@/lib/api"
import { campaigns as mockCampaigns, scripts as mockScripts } from "@/lib/mock"

type Campaign = {
  id: string; name: string; creatorId: string | null; creatorName: string; segment: string; message: string
  status: string; sentCount: number; failedCount: number; audience: number; sentAt: string | null; createdAt: string
  scheduledAt?: string | null; autoUnsend?: boolean; unsentCount?: number
  audienceLimit?: number; unsendAfterHours?: number; unsendRead?: boolean
}
type Script = { id: string; shortcut: string; category: string; body: string; priceCents: number }
type Creator = { id: string; displayName: string }

// Whales and the "No mass" list are always left out (Ryan: whales get personal messages only).
const segments: Record<string, string> = {
  all: "All fans", random: "Random list", spenders: "Spent anything", no_spend: "Never spent", ghosts: "Ghosts (silent fans)",
  spend100: "Smart list · Spent $100+", spend500: "Smart list · Spent $500+", sub3m: "Smart list · Subscribed 3+ months",
  renewing: "Smart list · Renews in 7 days", expired: "Smart list · Expired subscribers",
}
const statusVariant: Record<string, "default" | "secondary" | "outline" | "destructive"> = { sent: "default", sending: "secondary", draft: "outline", scheduled: "secondary", failed: "destructive" }

const demoCampaigns: Campaign[] = mockCampaigns.map((c) => ({
  id: c.id, name: c.name, creatorId: null, creatorName: c.creator, segment: "all", message: "", status: c.status === "Sent" ? "sent" : "draft",
  sentCount: c.sent, failedCount: 0, audience: 120, sentAt: null, createdAt: new Date().toISOString(),
}))
const demoScripts: Script[] = mockScripts.map((s) => ({ ...s, priceCents: (s.price ?? 0) * 100 }))

function NewCampaign({ base, creators, onDone }: { base: string; creators: Creator[]; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [creatorId, setCreatorId] = useState("all")
  const [segment, setSegment] = useState("all")
  const [message, setMessage] = useState("")
  const [when, setWhen] = useState("")
  const [autoUnsend, setAutoUnsend] = useState(true)
  const [limit, setLimit] = useState("100") // random list size
  const [hours, setHours] = useState("12") // unsend unanswered messages this long after sending
  const [unsendRead, setUnsendRead] = useState(false)
  const [busy, setBusy] = useState(false)

  async function save() {
    setBusy(true)
    try {
      await api(`${base}/campaigns`, { method: "POST", body: {
        name, creatorId: creatorId === "all" ? null : creatorId, segment, message, autoUnsend,
        unsendAfterHours: Number(hours), unsendRead, ...(segment === "random" ? { audienceLimit: Number(limit) } : {}),
        ...(when ? { scheduledAt: new Date(when).toISOString() } : {}),
      } })
      toast.success(when ? "Scheduled" : "Draft saved")
      setWhen("")
      setOpen(false)
      setName("")
      setMessage("")
      onDone()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save")
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button size="sm" className="h-8" onClick={() => setOpen(true)}><Plus /> New mass DM</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>New mass message</DialogTitle><DialogDescription>Keep it a short, curious opener to get a reply. Send the PPV only after the fan answers. Whales and the &quot;No mass&quot; list never get mass messages.</DialogDescription></DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2"><Label>Name</Label><Input maxLength={80} placeholder="Weekend drop" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2"><Label>Creator</Label>
                <Select value={creatorId} onValueChange={setCreatorId}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="all">All creators</SelectItem>{creators.map((c) => <SelectItem key={c.id} value={c.id}>{c.displayName}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="grid gap-2"><Label>Audience</Label>
                <Select value={segment} onValueChange={setSegment}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(segments).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-2"><Label>Message</Label><Textarea maxLength={2000} placeholder="Hey babe, I've got something special for you tonight…" value={message} onChange={(e) => setMessage(e.target.value)} /></div>
            {segment === "random" && (
              <div className="grid gap-2"><Label>How many fans (random pick)</Label>
                <Input type="number" min={10} max={5000} value={limit} onChange={(e) => setLimit(e.target.value)} /></div>
            )}
            <div className="grid gap-2"><Label>Schedule (optional)</Label>
              <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
            </div>
            <div className="grid gap-2 rounded-lg border p-3">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4" checked={autoUnsend} onChange={(e) => setAutoUnsend(e.target.checked)} />
                Unsend unanswered messages
              </label>
              {autoUnsend && (
                <>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <span>after</span>
                    <Select value={hours} onValueChange={setHours}><SelectTrigger size="sm" className="w-24"><SelectValue /></SelectTrigger>
                      <SelectContent>{Array.from({ length: 13 }, (_, i) => String(8 + i)).map((h) => <SelectItem key={h} value={h}>{h} hours</SelectItem>)}</SelectContent>
                    </Select>
                    <span>(before Fanvue&apos;s 24h limit)</span>
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4" checked={unsendRead} onChange={(e) => setUnsendRead(e.target.checked)} />
                    Also unsend messages the fan read but did not answer
                  </label>
                  <p className="text-xs text-muted-foreground">Unread messages are always unsent. Fans who answered keep their message.</p>
                </>
              )}
            </div>
          </div>
          <DialogFooter><Button onClick={save} disabled={busy || !name.trim() || !message.trim()}>{busy && <Loader2 className="animate-spin" />} {when ? "Schedule" : "Save draft"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function NewScript({ base, onDone }: { base: string; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [shortcut, setShortcut] = useState("")
  const [category, setCategory] = useState("")
  const [body, setBody] = useState("")
  const [price, setPrice] = useState("")

  async function save() {
    try {
      await api(`${base}/scripts`, { method: "POST", body: { shortcut, category, body, priceCents: Math.round((Number(price) || 0) * 100) } })
      toast.success("Script saved")
      setOpen(false)
      setShortcut("")
      setCategory("")
      setBody("")
      setPrice("")
      onDone()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save")
    }
  }

  return (
    <>
      <button onClick={() => setOpen(true)} className="flex min-h-32 items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground hover:bg-muted/40"><Plus className="mr-1 size-4" /> New script</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>New script</DialogTitle><DialogDescription>Chatters type the shortcut in the inbox to insert it.</DialogDescription></DialogHeader>
          <div className="grid gap-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="grid gap-2"><Label>Shortcut</Label><Input placeholder="/welcome" value={shortcut} onChange={(e) => setShortcut(e.target.value)} /></div>
              <div className="grid gap-2"><Label>Category</Label><Input placeholder="Opener" maxLength={40} value={category} onChange={(e) => setCategory(e.target.value)} /></div>
              <div className="grid gap-2"><Label>Suggested price</Label><Input type="number" min={0} placeholder="$0" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
            </div>
            <div className="grid gap-2"><Label>Message</Label><Textarea maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} /></div>
          </div>
          <DialogFooter><Button onClick={save} disabled={!shortcut.trim() || !body.trim()}>Save script</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export default function CampaignsPage() {
  const { workspace } = useWorkspace()
  const demo = workspace.id === "demo"
  const base = `/w/${workspace.slug}`
  // Pilot (Ryan): only QC (owners and admins) schedules, sends and unsends mass messages. Selected chatters may get this later.
  const canMass = roleRank[workspace.role] >= roleRank.admin
  const [campaigns, setCampaigns] = useState<Campaign[]>(demo ? demoCampaigns : [])
  const [scripts, setScripts] = useState<Script[]>(demo ? demoScripts : [])
  const [creators, setCreators] = useState<Creator[]>([])
  const [forbidden, setForbidden] = useState(false)

  const load = useCallback(() => {
    if (demo) return
    api<{ campaigns: Campaign[] }>(`${base}/campaigns`)
      .then((d) => setCampaigns(d.campaigns))
      .catch((e) => (e instanceof ApiError && e.status === 403 ? setForbidden(true) : toast.error(e.message)))
    api<{ scripts: Script[] }>(`${base}/scripts`).then((d) => setScripts(d.scripts)).catch(() => {})
    api<{ creators: Creator[] }>(`${base}/creators`).then((d) => setCreators(d.creators)).catch(() => {})
  }, [demo, base])
  useEffect(load, [load])

  // Poll while a campaign is sending.
  const sending = campaigns.some((c) => c.status === "sending")
  useEffect(() => {
    if (!sending || demo) return
    const t = setInterval(() => api<{ campaigns: Campaign[] }>(`${base}/campaigns`).then((d) => setCampaigns(d.campaigns)).catch(() => {}), 3000)
    return () => clearInterval(t)
  }, [sending, demo, base])

  async function act(fn: () => Promise<unknown>, ok: string) {
    try {
      await fn()
      toast.success(ok)
      load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong")
    }
  }

  if (forbidden)
    return (
      <>
        <PageHeader title="Campaigns" />
        <PageBody><p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Campaigns are for managers and admins only.</p></PageBody>
      </>
    )

  return (
    <>
      <PageHeader title="Campaigns" description="Mass DMs and saved scripts">{!demo && canMass && <NewCampaign base={base} creators={creators} onDone={load} />}</PageHeader>
      <PageBody>
        <Tabs defaultValue="mass">
          <TabsList><TabsTrigger value="mass">Mass DMs</TabsTrigger><TabsTrigger value="scripts">Scripts</TabsTrigger></TabsList>
          <TabsContent value="mass" className="mt-4">
            <Card className="py-0">
              <Table>
                <TableHeader><TableRow><TableHead>Campaign</TableHead><TableHead>Audience</TableHead><TableHead>Sent</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
                <TableBody>
                  {campaigns.length === 0 && <TableRow><TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">No campaigns yet</TableCell></TableRow>}
                  {campaigns.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell>
                        <div className="font-medium">{c.name}</div>
                        <div className="text-xs text-muted-foreground">{c.creatorName}{c.autoUnsend ? ` · unsends unanswered after ${c.unsendAfterHours ?? 12}h${c.unsendRead ? " (also read)" : ""}` : ""} · {c.sentAt ? new Date(c.sentAt).toLocaleString() : c.scheduledAt ? `scheduled ${new Date(c.scheduledAt).toLocaleString()}` : "not sent"}</div>
                      </TableCell>
                      <TableCell><Badge variant="outline">{segments[c.segment] ?? c.segment}</Badge>{(c.status === "draft" || c.status === "scheduled") && <span className="ml-2 text-xs text-muted-foreground">{c.audience} fans</span>}</TableCell>
                      <TableCell>{c.sentCount.toLocaleString()}{c.failedCount > 0 && <span className="ml-1 text-xs text-destructive">({c.failedCount} failed)</span>}{(c.unsentCount ?? 0) > 0 && <span className="ml-1 text-xs text-muted-foreground">({c.unsentCount} unsent)</span>}</TableCell>
                      <TableCell><Badge variant={statusVariant[c.status]} className="capitalize">{c.status === "sending" && <Loader2 className="animate-spin" />}{c.status}</Badge></TableCell>
                      <TableCell className="text-right">
                        {(c.status === "draft" || c.status === "scheduled") && !demo && canMass && (
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="outline" className="h-7" disabled={c.audience === 0}
                              onClick={() => confirm(`Send "${c.name}" to ${c.audience} fans now? This can't be undone.`) && act(() => api(`${base}/campaigns/${c.id}/send`, { method: "POST" }), "Sending started")}>
                              <Send /> Send
                            </Button>
                            <Button size="icon" variant="ghost" className="size-7"
                              onClick={() => confirm(`Delete "${c.name}"?`) && act(() => api(`${base}/campaigns/${c.id}`, { method: "DELETE" }), "Deleted")}>
                              <Trash2 />
                            </Button>
                          </div>
                        )}
                        {c.status === "sent" && !demo && canMass && (
                          <Button size="sm" variant="outline" className="h-7"
                            onClick={() => confirm(`Unsend the messages of "${c.name}" that fans have not answered? This includes ones that were read.`) && act(() => api(`${base}/campaigns/${c.id}/unsend`, { method: "POST" }), "Unsending started")}>
                            <Undo2 /> Unsend unanswered
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </TabsContent>
          <TabsContent value="scripts" className="mt-4 grid gap-4 md:grid-cols-2">
            {scripts.map((s) => (
              <Card key={s.id}>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle><code>{s.shortcut}</code></CardTitle>
                    <div className="flex items-center gap-1">
                      {s.category && <Badge variant="secondary">{s.category}</Badge>}
                      {!demo && (
                        <Button size="icon" variant="ghost" className="size-7"
                          onClick={() => confirm(`Delete ${s.shortcut}?`) && act(() => api(`${base}/scripts/${s.id}`, { method: "DELETE" }), "Script deleted")}>
                          <Trash2 />
                        </Button>
                      )}
                    </div>
                  </div>
                  <CardDescription>{s.priceCents ? `Suggested PPV $${(s.priceCents / 100).toFixed(2)}` : "Text only"}</CardDescription>
                </CardHeader>
                <CardContent className="text-sm whitespace-pre-wrap">{s.body}</CardContent>
              </Card>
            ))}
            {!demo && <NewScript base={base} onDone={load} />}
          </TabsContent>
        </Tabs>
      </PageBody>
    </>
  )
}
