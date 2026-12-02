"use client"

import { useEffect, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api } from "@/lib/api"

type Tot = { Calls: number; TokensIn: number; TokensOut: number; Errors: number; CostMicro: number }
type Grp = { key: string; calls: number; tokens: number; costMicro: number }
type Usage = { today: Tot; week: Tot; month: Tot; byModel: Grp[]; byKind: Grp[]; byCreator: Grp[]; byUser: Grp[]; byWorkspace: Grp[]; byDay: Grp[] }
type Call = { workspace: string; id: number; at: string; kind: string; creator: string; user: string; model: string; tokensIn: number; tokensOut: number; costMicro: number; ms: number; error: string }
type Filters = { ws: string; user: string; model: string; kind: string; from: string; to: string }
type Opts = { workspaces: { id: string; name: string }[]; users: { id: string; name: string }[]; models: { id: string }[] }

const ALL = "all"
const usd = (m: number) => `$${(m / 1e6).toFixed(m > 1e6 ? 2 : 4)}`
const num = (n: number) => n.toLocaleString()

function StatCard({ label, t }: { label: string; t?: Tot }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="font-data text-2xl">
          {t ? num(t.Calls) : <Skeleton className="h-7 w-16" />}
          <span className="text-xs font-normal text-muted-foreground"> calls</span>
        </CardTitle>
        <CardAction>
          {t && t.Errors > 0 ? <Badge variant="destructive">{t.Errors} errors</Badge> : t ? <Badge variant="secondary">OK</Badge> : null}
        </CardAction>
      </CardHeader>
      <CardContent className="text-xs text-muted-foreground">
        {t ? `${num(t.TokensIn + t.TokensOut)} tokens · ${usd(t.CostMicro)}` : <Skeleton className="h-4 w-32" />}
      </CardContent>
    </Card>
  )
}

function Breakdown({ title, rows, range }: { title: string; rows: Grp[]; range: string }) {
  const calls = rows.reduce((sum, r) => sum + r.calls, 0)
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="border-b py-3">
        <CardTitle>{title}</CardTitle>
        <CardDescription className="text-xs">{range}</CardDescription>
        <CardAction><Badge variant="outline" className="font-data">{num(calls)} calls</Badge></CardAction>
      </CardHeader>
      <CardContent className="divide-y p-0">
        {rows.length === 0 ? (
          <p className="p-3 text-xs text-muted-foreground">No calls yet</p>
        ) : rows.map((r) => (
          <div key={r.key} className="flex items-center justify-between gap-2 px-4 py-1.5 text-xs">
            <span className="truncate">{r.key}</span>
            <span className="shrink-0 font-data tabular-nums text-muted-foreground">{num(r.calls)} · {num(r.tokens)} tok · {usd(r.costMicro)}</span>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

// Admin view of all LLM use: totals, cost, and every call with its full prompt and answer.
export default function AdminAIPage() {
  const [u, setU] = useState<Usage | null>(null)
  const [calls, setCalls] = useState<Call[]>([])
  const [f, setF] = useState<Filters>({ ws: "", user: "", model: "", kind: "", from: "", to: "" })
  const [opts, setOpts] = useState<Opts>({ workspaces: [], users: [], models: [] })
  const [errOnly, setErrOnly] = useState(false)
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString()
  const [open, setOpen] = useState<{ call: Call; system: string; user: string; answer: string; conversationId: string } | null>(null)
  const base = "/admin/ai"
  const [denied, setDenied] = useState(false)

  useEffect(() => { api<Opts>(`${base}/filters`).then(setOpts).catch(() => {}) }, [base])
  useEffect(() => { api<Usage>(`${base}/usage?${qs}`).then(setU).catch(() => setDenied(true)) }, [base, qs])
  useEffect(() => {
    api<{ calls: Call[] }>(`${base}/calls?${qs}&errors=${errOnly ? 1 : ""}`).then((d) => setCalls(d.calls)).catch(() => {})
  }, [base, qs, errOnly])

  async function show(call: Call) {
    const d = await api<{ system: string; user: string; answer: string; conversationId: string }>(`${base}/calls/${call.id}`)
    setOpen({ call, ...d })
  }
  async function more() {
    const d = await api<{ calls: Call[] }>(`${base}/calls?${qs}&errors=${errOnly ? 1 : ""}&before=${calls[calls.length - 1]?.id}`)
    setCalls([...calls, ...d.calls])
  }
  const set = (key: keyof Filters) => (v: string) => setF({ ...f, [key]: v === ALL ? "" : v })
  const clear = () => { setF({ ws: "", user: "", model: "", kind: "", from: "", to: "" }); setErrOnly(false) }
  const range = f.from || f.to ? `(${f.from || "start"} → ${f.to || "today"})` : "(last 30 days)"
  const max = Math.max(1, ...(u?.byDay.map((d) => d.calls) ?? [1]))
  const selects: { key: keyof Filters; label: string; items: { value: string; label: string }[] }[] = [
    { key: "ws", label: "All workspaces", items: opts.workspaces.map((o) => ({ value: o.id, label: o.name })) },
    { key: "user", label: "All users", items: [{ value: "system", label: "Background job" }, ...opts.users.map((o) => ({ value: o.id, label: o.name }))] },
    { key: "model", label: "All models", items: opts.models.map((o) => ({ value: o.id, label: o.id })) },
    { key: "kind", label: "All types", items: ["suggest", "memory", "summary"].map((k) => ({ value: k, label: k })) },
  ]

  return (
    <>
      <header className="border-b px-4 py-3">
        <h1 className="font-display text-base font-bold">Super admin · AI usage</h1>
        <p className="text-xs text-muted-foreground">Every AI call across all workspaces: tokens, cost, prompt and answer</p>
      </header>
      <div className="p-4">
        {denied ? (
          <Card className="border-dashed">
            <CardContent className="py-8 text-center text-sm text-muted-foreground">Super admin only.</CardContent>
          </Card>
        ) : !u ? (
          <div className="grid gap-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <StatCard label="Last 24 hours" /><StatCard label="7 days" /><StatCard label="30 days" />
            </div>
            <Card><CardContent className="py-6"><Skeleton className="h-16 w-full" /></CardContent></Card>
          </div>
        ) : (
          <div className="grid gap-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <StatCard label="Last 24 hours" t={u.today} />
              <StatCard label="7 days" t={u.week} />
              <StatCard label="30 days" t={u.month} />
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Calls per day</CardTitle>
                <CardDescription>{range}</CardDescription>
              </CardHeader>
              <CardContent>
                {u.byDay.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No calls yet</p>
                ) : (
                  <div className="flex h-20 items-end gap-1">
                    {u.byDay.map((d) => (
                      <div key={d.key} title={`${d.key}: ${d.calls}`} className="flex-1 rounded-sm bg-brand" style={{ height: `${Math.max(6, (d.calls / max) * 100)}%` }} />
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              <Breakdown title="By user" rows={u.byUser} range={range} />
              <Breakdown title="By workspace" rows={u.byWorkspace} range={range} />
              <Breakdown title="By type" rows={u.byKind} range={range} />
              <Breakdown title="By model" rows={u.byModel} range={range} />
              <Breakdown title="By creator" rows={u.byCreator} range={range} />
            </div>

            <Card>
              <CardHeader className="border-b">
                <CardTitle>Recent calls</CardTitle>
                <CardDescription>Click a row for the full prompt, answer and cost</CardDescription>
                <CardAction><Badge variant="outline" className="font-data">{num(calls.length)}</Badge></CardAction>
              </CardHeader>
              <CardContent className="p-0">
                <div className="flex flex-wrap items-center gap-2 border-b p-3">
                  <Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} className="h-8 w-36" aria-label="From" />
                  <span className="text-xs text-muted-foreground">to</span>
                  <Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} className="h-8 w-36" aria-label="To" />
                  {selects.map((s) => (
                    <Select key={s.key} value={f[s.key] || ALL} onValueChange={set(s.key)}>
                      <SelectTrigger size="sm" className="max-w-44" aria-label={s.label}>
                        <SelectValue placeholder={s.label} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={ALL}>{s.label}</SelectItem>
                        {s.items.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  ))}
                  <Button size="sm" variant={errOnly ? "default" : "outline"} onClick={() => setErrOnly(!errOnly)}>Errors only</Button>
                  {(!Object.values(f).every((v) => !v) || errOnly) && <Button size="sm" variant="ghost" onClick={clear}>Clear</Button>}
                </div>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {["Time", "Workspace", "Who", "Type", "Creator", "Model", "Tokens", "Cost", "Sec", "Status"].map((h) => (
                          <TableHead key={h}>{h}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {calls.map((c) => (
                        <TableRow key={c.id} className="cursor-pointer" onClick={() => show(c)}>
                          <TableCell className="whitespace-nowrap">{new Date(c.at).toLocaleString()}</TableCell>
                          <TableCell>{c.workspace}</TableCell>
                          <TableCell>{c.user || "Background job"}</TableCell>
                          <TableCell>{c.kind}</TableCell>
                          <TableCell>{c.creator || "–"}</TableCell>
                          <TableCell className="max-w-40 truncate">{c.model}</TableCell>
                          <TableCell className="font-data tabular-nums">{num(c.tokensIn)} / {num(c.tokensOut)}</TableCell>
                          <TableCell className="font-data tabular-nums">{usd(c.costMicro)}</TableCell>
                          <TableCell className="font-data tabular-nums">{(c.ms / 1000).toFixed(1)}</TableCell>
                          <TableCell>{c.error ? <Badge variant="destructive">Error</Badge> : <Badge variant="outline">OK</Badge>}</TableCell>
                        </TableRow>
                      ))}
                      {calls.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={10} className="py-6 text-center text-muted-foreground">No calls yet</TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
              {calls.length >= 50 && (
                <CardContent className="flex justify-center pb-4">
                  <Button variant="outline" size="sm" onClick={more}>Load more</Button>
                </CardContent>
              )}
            </Card>
          </div>
        )}
      </div>
      <Sheet open={!!open} onOpenChange={(o) => { if (!o) setOpen(null) }}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{open?.call.kind} call #{open?.call.id}</SheetTitle>
            <SheetDescription>Prompt, answer and cost for this AI call</SheetDescription>
          </SheetHeader>
          {open && (
            <div className="grid gap-3 px-4 pb-6">
              <Card className="gap-2 py-3">
                <CardContent>
                  <dl className="grid grid-cols-[7rem_1fr] gap-x-2 gap-y-1 text-xs">
                    {([
                      ["Time", new Date(open.call.at).toLocaleString()],
                      ["Workspace", open.call.workspace], ["Creator", open.call.creator || "–"],
                      ["Triggered by", open.call.user || "Background job"],
                      ["Chat", open.conversationId || "–"], ["Model", open.call.model],
                      ["Tokens in / out", `${num(open.call.tokensIn)} / ${num(open.call.tokensOut)}`],
                      ["Cost", usd(open.call.costMicro)], ["Duration", `${(open.call.ms / 1000).toFixed(1)} s`],
                      ["Prompt size", `${num(open.system.length + open.user.length)} chars`],
                      ["Status", open.call.error ? "Error" : "OK"],
                    ] as [string, string][]).map(([k, v]) => (
                      <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="break-all font-data">{v}</dd></div>
                    ))}
                  </dl>
                </CardContent>
              </Card>
              {open.call.error && (
                <Card className="border-destructive/40 bg-destructive/10">
                  <CardContent className="py-2">
                    <pre className="whitespace-pre-wrap text-xs text-destructive">{open.call.error}</pre>
                  </CardContent>
                </Card>
              )}
              {([["System prompt", open.system], ["User prompt", open.user], ["Answer", open.answer]] as [string, string][]).map(([t, v]) => (
                <Card key={t} className="gap-2 py-3">
                  <CardHeader className="px-4 py-0"><CardTitle>{t}</CardTitle></CardHeader>
                  <CardContent>
                    <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-2 text-xs">{v || "(removed after 14 days or empty)"}</pre>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </SheetContent>
      </Sheet>
    </>
  )
}
