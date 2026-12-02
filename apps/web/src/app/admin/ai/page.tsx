"use client"

import { useCallback, useEffect, useState } from "react"
import { RefreshCw } from "lucide-react"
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

function Total({ label, t }: { label: string; t?: Tot }) {
  return (
    <div className="px-3 py-2">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {label}
        {t && t.Errors > 0 && <Badge variant="destructive" className="h-4 px-1 text-[10px]">{t.Errors} error{t.Errors === 1 ? "" : "s"}</Badge>}
      </div>
      <div className="font-data text-lg leading-tight font-semibold">
        {t ? num(t.Calls) : <Skeleton className="my-1 h-5 w-10" />} <span className="text-[11px] font-normal text-muted-foreground">calls</span>
      </div>
      <div className="text-[11px] text-muted-foreground">
        {t ? `${num(t.TokensIn + t.TokensOut)} tok · ${usd(t.CostMicro)}` : <Skeleton className="h-3 w-24" />}
      </div>
    </div>
  )
}

function Group({ title, rows }: { title: string; rows: Grp[] }) {
  const calls = rows.reduce((sum, r) => sum + r.calls, 0)
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium">{title}</span>
        <span className="font-data text-[11px] text-muted-foreground">{num(calls)}</span>
      </div>
      {rows.length === 0 ? <p className="text-[11px] text-muted-foreground">No calls</p> : rows.slice(0, 6).map((r) => (
        <div key={r.key} className="flex items-baseline justify-between gap-2 text-[11px] leading-5">
          <span className="truncate" title={r.key}>{r.key}</span>
          <span className="shrink-0 font-data tabular-nums text-muted-foreground">{num(r.calls)} · {usd(r.costMicro)}</span>
        </div>
      ))}
      {rows.length > 6 && <div className="text-[11px] text-muted-foreground">+{rows.length - 6} more</div>}
    </div>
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
  const [refreshing, setRefreshing] = useState(false)

  const loadUsage = useCallback(() => {
    api<Usage>(`${base}/usage?${qs}`).then(setU).catch(() => setDenied(true)).finally(() => setRefreshing(false))
  }, [base, qs])
  const loadCalls = useCallback(() => {
    api<{ calls: Call[] }>(`${base}/calls?${qs}&errors=${errOnly ? 1 : ""}`).then((d) => setCalls(d.calls)).catch(() => {})
  }, [base, qs, errOnly])
  const loadFilters = () => api<Opts>(`${base}/filters`).then(setOpts).catch(() => {})

  useEffect(() => {
    loadFilters()
    loadUsage()
    loadCalls()
  }, [base, loadUsage, loadCalls])

  const refresh = () => {
    setRefreshing(true)
    setDenied(false)
    loadFilters()
    loadUsage()
    loadCalls()
  }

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
      <header className="border-b px-4 py-2">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h1 className="font-display text-base font-bold">Super admin · AI usage</h1>
            <p className="text-xs text-muted-foreground">All workspaces: tokens, cost, prompt and answer</p>
          </div>
          <Button size="sm" variant="outline" className="h-7 gap-1.5 px-2 text-xs" onClick={refresh} disabled={refreshing}>
            <RefreshCw className={refreshing ? "size-3.5 animate-spin" : "size-3.5"} />
            Refresh
          </Button>
        </div>
      </header>
      <div className="p-3">
        {denied ? (
          <Card className="border-dashed">
            <CardContent className="py-6 text-center text-sm text-muted-foreground">Super admin only.</CardContent>
          </Card>
        ) : !u ? (
          <div className="grid gap-3">
            <Card><CardContent className="grid grid-cols-3 divide-x"><Total label="Last 24 hours" /><Total label="7 days" /><Total label="30 days" /></CardContent></Card>
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <div className="grid gap-3">
            <div className="grid gap-3 lg:grid-cols-3">
              <Card className="gap-0 py-0 lg:col-span-2">
                <CardHeader className="border-b py-2">
                  <CardTitle>Totals</CardTitle>
                  <CardDescription className="text-xs">{range}</CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-3 divide-x p-0">
                  <Total label="Last 24 hours" t={u.today} />
                  <Total label="7 days" t={u.week} />
                  <Total label="30 days" t={u.month} />
                </CardContent>
              </Card>
              <Card className="gap-0 py-0">
                <CardHeader className="border-b py-2">
                  <CardTitle>Calls per day</CardTitle>
                  <CardDescription className="text-xs">{range}</CardDescription>
                </CardHeader>
                <CardContent className="py-2">
                  {u.byDay.length === 0 ? <p className="text-[11px] text-muted-foreground">No calls yet</p> : (
                    <div className="flex h-12 items-end gap-0.5">
                      {u.byDay.map((d) => (
                        <div key={d.key} title={`${d.key}: ${d.calls}`} className="flex-1 rounded-sm bg-brand" style={{ height: `${Math.max(6, (d.calls / max) * 100)}%` }} />
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card className="gap-0 py-0">
              <CardHeader className="border-b py-2">
                <CardTitle>Breakdown</CardTitle>
                <CardDescription className="text-xs">{range} · top 6 each</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-x-4 gap-y-3 py-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                <Group title="By user" rows={u.byUser} />
                <Group title="By workspace" rows={u.byWorkspace} />
                <Group title="By type" rows={u.byKind} />
                <Group title="By model" rows={u.byModel} />
                <Group title="By creator" rows={u.byCreator} />
              </CardContent>
            </Card>

            <Card className="gap-0 py-0">
              <CardHeader className="border-b py-2">
                <CardTitle>Calls</CardTitle>
                <CardDescription className="text-xs">Click a row for the full prompt, answer and cost</CardDescription>
                <CardAction><Badge variant="outline" className="font-data">{num(calls.length)}</Badge></CardAction>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-1.5 border-b px-3 py-2">
                <Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} className="h-7 w-32 px-1.5 text-xs" aria-label="From" />
                <span className="text-[11px] text-muted-foreground">to</span>
                <Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} className="h-7 w-32 px-1.5 text-xs" aria-label="To" />
                {selects.map((s) => (
                  <Select key={s.key} value={f[s.key] || ALL} onValueChange={set(s.key)}>
                    <SelectTrigger size="sm" className="h-7 max-w-40 px-2 text-xs" aria-label={s.label}>
                      <SelectValue placeholder={s.label} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL}>{s.label}</SelectItem>
                      {s.items.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                ))}
                <Button size="sm" variant={errOnly ? "default" : "outline"} className="h-7 px-2 text-xs" onClick={() => setErrOnly(!errOnly)}>Errors only</Button>
                {(!Object.values(f).every((v) => !v) || errOnly) && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={clear}>Clear</Button>}
              </CardContent>
              <CardContent className="overflow-x-auto p-0 [&_td]:py-1 [&_th]:h-7">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {["Time", "Workspace", "Who", "Type", "Creator", "Model", "Tokens", "Cost", "Sec", "Status"].map((h) => (
                        <TableHead key={h} className="text-[11px]">{h}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {calls.map((c) => (
                      <TableRow key={c.id} className="cursor-pointer" onClick={() => show(c)}>
                        <TableCell className="text-xs whitespace-nowrap">{new Date(c.at).toLocaleString()}</TableCell>
                        <TableCell className="text-xs">{c.workspace}</TableCell>
                        <TableCell className="text-xs">{c.user || "Background job"}</TableCell>
                        <TableCell className="text-xs">{c.kind}</TableCell>
                        <TableCell className="text-xs">{c.creator || "–"}</TableCell>
                        <TableCell className="max-w-40 truncate text-xs">{c.model}</TableCell>
                        <TableCell className="font-data text-xs tabular-nums">{num(c.tokensIn)} / {num(c.tokensOut)}</TableCell>
                        <TableCell className="font-data text-xs tabular-nums">{usd(c.costMicro)}</TableCell>
                        <TableCell className="font-data text-xs tabular-nums">{(c.ms / 1000).toFixed(1)}</TableCell>
                        <TableCell><Badge variant={c.error ? "destructive" : "outline"} className="h-4 px-1 text-[10px]">{c.error ? "Error" : "OK"}</Badge></TableCell>
                      </TableRow>
                    ))}
                    {calls.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={10} className="py-6 text-center text-xs text-muted-foreground">No calls yet</TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </CardContent>
              {calls.length >= 50 && (
                <CardContent className="flex justify-center py-2">
                  <Button variant="outline" size="sm" className="h-7 text-xs" onClick={more}>Load more</Button>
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
