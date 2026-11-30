"use client"

import { useCallback, useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { PageBody, PageHeader } from "@/components/page-header"
import { useWorkspace } from "@/components/workspace-provider"
import { api, roleRank } from "@/lib/api"

type Line = { teamUserUuid: string; name: string | null; shareBps: number; grossCents: number }
type Override = {
  id: string; invoiceId: string; grossCents: number; paidAt: string
  original: { kind: string; name: string | null }
  lines: Line[]; reason: string; createdBy: string; createdAt: string
  voidedAt: string | null; voidedBy: string | null; voidReason: string | null
}
type Details = {
  invoiceId: string; grossCents: number; paidAt: string; canOverride: boolean
  automatic: { kind: string; name: string | null }
  override: Override | null
  teamMembers: { teamUserUuid: string; name: string }[]
}
type Status = { configured?: boolean; connected?: boolean; error?: string }

const money = (c: number) => `${c < 0 ? "-" : ""}$${(Math.abs(c) / 100).toFixed(2)}`
const thisMonth = () => new Date().toISOString().slice(0, 7)
const who = (kind: string, name: string | null) => name || (kind === "creator" ? "Creator" : "Unattributed")

export default function TipCreditPage() {
  const { workspace } = useWorkspace()
  const demo = workspace.id === "demo"
  const isAdmin = roleRank[workspace.role] >= roleRank.admin
  const base = `/w/${workspace.slug}/tip-overrides`

  const [month, setMonth] = useState(thisMonth())
  const [showVoided, setShowVoided] = useState(false)
  const [list, setList] = useState<(Status & { overrides?: Override[] }) | null>(null)
  const [invoiceId, setInvoiceId] = useState("")
  const [details, setDetails] = useState<Details | null>(null)
  const [looking, setLooking] = useState(false)
  const [lines, setLines] = useState<{ id: string; pct: string }[]>([{ id: "", pct: "100" }])
  const [reason, setReason] = useState("")
  const [saving, setSaving] = useState(false)
  const [voiding, setVoiding] = useState<Override | null>(null)
  const [voidReason, setVoidReason] = useState("")

  const load = useCallback(() => {
    if (demo || !isAdmin) return
    api<Status & { overrides?: Override[] }>(`${base}?month=${month}${showVoided ? "&voided=1" : ""}`)
      .then(setList).catch((e) => setList({ error: e.message }))
  }, [demo, isAdmin, base, month, showVoided])
  useEffect(load, [load])

  async function lookup() {
    setLooking(true); setDetails(null)
    try {
      const d = await api<Details>(`${base}/tip/${encodeURIComponent(invoiceId.trim())}`)
      setDetails(d); setLines([{ id: "", pct: "100" }]); setReason("")
    } catch (e) { toast.error((e as Error).message) }
    setLooking(false)
  }

  const total = lines.reduce((s, l) => s + (Number(l.pct) || 0), 0)
  const valid = !!details?.canOverride && reason.trim() !== "" && lines.every((l) => l.id) && Math.abs(total - 100) < 0.001

  async function save() {
    if (!details) return
    setSaving(true)
    try {
      await api(base, { method: "POST", body: {
        invoiceId: details.invoiceId, reason: reason.trim(), replace: !!details.override && !details.override.voidedAt,
        lines: lines.map((l) => ({ teamUserUuid: l.id, sharePct: Number(l.pct) })),
      } })
      toast.success("Tip credit changed")
      setDetails(null); setInvoiceId(""); load()
    } catch (e) { toast.error((e as Error).message) }
    setSaving(false)
  }

  async function doVoid() {
    if (!voiding) return
    try {
      await api(`${base}/${voiding.id}/void`, { method: "POST", body: { reason: voidReason.trim() } })
      toast.success("Override voided, the automatic credit applies again")
      setVoiding(null); setVoidReason(""); load()
    } catch (e) { toast.error((e as Error).message) }
  }

  const setLine = (i: number, p: Partial<{ id: string; pct: string }>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)))
  const split5050 = () => setLines((ls) => [{ id: ls[0]?.id ?? "", pct: "50" }, { id: ls[1]?.id ?? "", pct: "50" }])

  let body: React.ReactNode
  if (!isAdmin) body = <p className="text-sm text-muted-foreground">Only owners and admins can change tip credit.</p>
  else if (demo) body = <p className="text-sm text-muted-foreground">Not available in the demo workspace.</p>
  else if (list?.error) body = <p className="text-sm text-destructive">{list.error}</p>
  else if (list && list.configured === false) body = <p className="text-sm text-muted-foreground">The QC service is not configured on this server (QC_BRIDGE_URL).</p>
  else if (list && list.connected === false) body = <p className="text-sm text-muted-foreground">Connect a Fanvue agency in Connections first. Tip credit is read from your agency&apos;s QC data.</p>
  else if (!list) body = <Loader2 className="size-5 animate-spin text-muted-foreground" />
  else
    body = (
      <>
        <Card>
          <CardHeader>
            <CardTitle>Change a tip</CardTitle>
            <CardDescription>Paste the tip&apos;s payment id. The automatic credit is never changed, the override sits next to it.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Input placeholder="Payment / invoice id" value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)} />
              <Button onClick={lookup} disabled={!invoiceId.trim() || looking}>{looking ? <Loader2 className="size-4 animate-spin" /> : "Find"}</Button>
            </div>
            {details && (
              <div className="space-y-4">
                <div className="rounded-lg border p-3 text-sm">
                  <div><span className="font-data font-bold">{money(details.grossCents)}</span> tip · {new Date(details.paidAt).toLocaleString()}</div>
                  <div className="text-muted-foreground">Automatic credit: {who(details.automatic.kind, details.automatic.name)}</div>
                  {details.override && !details.override.voidedAt && (
                    <div className="mt-1 text-amber-600">Already overridden. Saving replaces it (the old one stays in history).</div>
                  )}
                  {!details.canOverride && <div className="mt-1 text-destructive">Only in-chat tips can be changed.</div>}
                </div>
                {details.canOverride && (
                  <>
                    <div className="space-y-2">
                      {lines.map((l, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <Select value={l.id} onValueChange={(v) => setLine(i, { id: v })}>
                            <SelectTrigger className="flex-1"><SelectValue placeholder="Chatter" /></SelectTrigger>
                            <SelectContent>{details.teamMembers.map((t) => <SelectItem key={t.teamUserUuid} value={t.teamUserUuid}>{t.name}</SelectItem>)}</SelectContent>
                          </Select>
                          <Input className="w-24" inputMode="decimal" value={l.pct} onChange={(e) => setLine(i, { pct: e.target.value })} />
                          <span className="text-sm text-muted-foreground">%</span>
                          {lines.length > 1 && <Button variant="ghost" size="sm" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>Remove</Button>}
                        </div>
                      ))}
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <Button variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, { id: "", pct: "" }])} disabled={lines.length >= 10}>Add chatter</Button>
                        <Button variant="outline" size="sm" onClick={split5050}>Split 50/50</Button>
                        <span className={Math.abs(total - 100) < 0.001 ? "text-muted-foreground" : "text-destructive"}>Total {total}%</span>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Reason (required)</Label>
                      <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is this tip being moved or split?" />
                    </div>
                    <Button onClick={save} disabled={!valid || saving}>{saving ? "Saving…" : "Save change"}</Button>
                  </>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="py-0">
          <CardHeader className="pt-4">
            <CardTitle>History</CardTitle>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Input type="month" className="w-44" value={month} onChange={(e) => setMonth(e.target.value)} />
              <label className="flex items-center gap-2 text-sm"><Checkbox checked={showVoided} onCheckedChange={(v) => setShowVoided(v === true)} /> Show voided</label>
            </div>
          </CardHeader>
          <Table>
            <TableHeader><TableRow>
              <TableHead>Tip</TableHead><TableHead>Was</TableHead><TableHead>Now</TableHead><TableHead>Reason</TableHead><TableHead>Changed</TableHead><TableHead />
            </TableRow></TableHeader>
            <TableBody>
              {(list.overrides ?? []).length === 0 && <TableRow><TableCell colSpan={6} className="py-6 text-center text-sm text-muted-foreground">No overrides this month</TableCell></TableRow>}
              {(list.overrides ?? []).map((o) => (
                <TableRow key={o.id} className={o.voidedAt ? "opacity-60" : ""}>
                  <TableCell className="text-sm"><div className="font-data">{money(o.grossCents)}</div><div className="text-xs text-muted-foreground">{new Date(o.paidAt).toLocaleDateString()}</div></TableCell>
                  <TableCell className="text-sm">{who(o.original.kind, o.original.name)}</TableCell>
                  <TableCell className="text-sm">{o.lines.map((l) => <div key={l.teamUserUuid}>{l.name ?? "Chatter"} · {l.shareBps / 100}% · {money(l.grossCents)}</div>)}</TableCell>
                  <TableCell className="max-w-56 text-sm">{o.reason}{o.voidedAt && <div className="text-xs text-muted-foreground">Voided: {o.voidReason}</div>}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{o.createdBy}<br />{new Date(o.createdAt).toLocaleString()}{o.voidedAt && <Badge variant="outline" className="ml-1">voided</Badge>}</TableCell>
                  <TableCell>{!o.voidedAt && <Button variant="ghost" size="sm" onClick={() => setVoiding(o)}>Void</Button>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </>
    )

  return (
    <>
      <PageHeader title="Tip credit" description="Move or split who gets credit for an in-chat tip" />
      <PageBody>{body}</PageBody>
      <Dialog open={!!voiding} onOpenChange={(o) => !o && setVoiding(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Void this override?</DialogTitle><DialogDescription>The automatic credit applies again. The override stays in history.</DialogDescription></DialogHeader>
          <Textarea value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="Reason (required)" />
          <DialogFooter><Button variant="outline" onClick={() => setVoiding(null)}>Cancel</Button><Button onClick={doVoid} disabled={!voidReason.trim()}>Void</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
