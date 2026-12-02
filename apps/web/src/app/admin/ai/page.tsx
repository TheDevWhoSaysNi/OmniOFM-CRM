"use client"

import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { api } from "@/lib/api"

type Tot = { Calls: number; TokensIn: number; TokensOut: number; Errors: number; CostMicro: number }
type Grp = { key: string; calls: number; tokens: number; costMicro: number }
type Usage = { today: Tot; week: Tot; month: Tot; byModel: Grp[]; byKind: Grp[]; byCreator: Grp[]; byDay: Grp[] }
type Call = { workspace: string; id: number; at: string; kind: string; creator: string; user: string; model: string; tokensIn: number; tokensOut: number; costMicro: number; ms: number; error: string }

const usd = (m: number) => `$${(m / 1e6).toFixed(m > 1e6 ? 2 : 4)}`
const num = (n: number) => n.toLocaleString()

function Cards({ label, t }: { label: string; t?: Tot }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-data text-xl font-semibold">{t ? num(t.Calls) : "–"} <span className="text-xs font-normal text-muted-foreground">calls</span></div>
      <div className="mt-1 text-xs text-muted-foreground">{t ? `${num(t.TokensIn + t.TokensOut)} tokens · ${usd(t.CostMicro)}` : ""}{t && t.Errors > 0 && <span className="text-destructive"> · {t.Errors} errors</span>}</div>
    </div>
  )
}

function Breakdown({ title, rows }: { title: string; rows: Grp[] }) {
  return (
    <div className="rounded-lg border">
      <div className="border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">{title} (30 days)</div>
      {rows.length === 0 ? <p className="p-3 text-xs text-muted-foreground">No calls yet</p> : rows.map((r) => (
        <div key={r.key} className="flex items-center justify-between gap-2 border-t px-3 py-1.5 text-xs first:border-t-0">
          <span className="truncate">{r.key}</span>
          <span className="shrink-0 font-data text-muted-foreground">{num(r.calls)} · {num(r.tokens)} tok · {usd(r.costMicro)}</span>
        </div>
      ))}
    </div>
  )
}

// Admin view of all LLM use: totals, cost, and every call with its full prompt and answer.
export default function AdminAIPage() {
  const [u, setU] = useState<Usage | null>(null)
  const [calls, setCalls] = useState<Call[]>([])
  const [kind, setKind] = useState("")
  const [errOnly, setErrOnly] = useState(false)
  const [open, setOpen] = useState<{ call: Call; system: string; user: string; answer: string; conversationId: string } | null>(null)
  const base = "/admin/ai"
  const [denied, setDenied] = useState(false)

  useEffect(() => { api<Usage>(`${base}/usage`).then(setU).catch(() => setDenied(true)) }, [base])
  useEffect(() => {
    api<{ calls: Call[] }>(`${base}/calls?kind=${kind}&errors=${errOnly ? 1 : ""}`).then((d) => setCalls(d.calls)).catch(() => {})
  }, [base, kind, errOnly])

  async function show(call: Call) {
    const d = await api<{ system: string; user: string; answer: string; conversationId: string }>(`${base}/calls/${call.id}`)
    setOpen({ call, ...d })
  }
  async function more() {
    const d = await api<{ calls: Call[] }>(`${base}/calls?kind=${kind}&errors=${errOnly ? 1 : ""}&before=${calls[calls.length - 1]?.id}`)
    setCalls([...calls, ...d.calls])
  }
  const max = Math.max(1, ...(u?.byDay.map((d) => d.calls) ?? [1]))

  return (
    <>
      <header className="border-b px-4 py-3"><h1 className="font-display text-base font-bold">Super admin · AI usage</h1><p className="text-xs text-muted-foreground">Every AI call across all workspaces: tokens, cost, prompt and answer</p></header>
      <div className="p-4">
        {denied ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Super admin only.</p> : !u ? <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" /> : (
          <div className="grid gap-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Cards label="Last 24 hours" t={u.today} /><Cards label="7 days" t={u.week} /><Cards label="30 days" t={u.month} />
            </div>
            <div className="rounded-lg border p-3">
              <div className="mb-2 text-xs text-muted-foreground">Calls per day (14 days)</div>
              <div className="flex h-16 items-end gap-1">
                {u.byDay.map((d) => <div key={d.key} title={`${d.key}: ${d.calls}`} className="flex-1 rounded-sm bg-brand" style={{ height: `${Math.max(6, (d.calls / max) * 100)}%` }} />)}
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <Breakdown title="By type" rows={u.byKind} /><Breakdown title="By model" rows={u.byModel} /><Breakdown title="By creator" rows={u.byCreator} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {["", "suggest", "memory", "summary"].map((k) => <Button key={k} size="sm" variant={kind === k ? "default" : "outline"} onClick={() => setKind(k)}>{k || "All"}</Button>)}
              <Button size="sm" variant={errOnly ? "default" : "outline"} onClick={() => setErrOnly(!errOnly)}>Errors only</Button>
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 text-left text-muted-foreground"><tr>
                  {["Time", "Workspace", "Type", "Creator", "Model", "Tokens", "Cost", "Sec", "Status"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}
                </tr></thead>
                <tbody>
                  {calls.map((c) => (
                    <tr key={c.id} className="cursor-pointer border-t hover:bg-muted/30" onClick={() => show(c)}>
                      <td className="whitespace-nowrap px-3 py-1.5">{new Date(c.at).toLocaleString()}</td>
                      <td className="px-3 py-1.5">{c.workspace}</td>
                      <td className="px-3 py-1.5">{c.kind}</td>
                      <td className="px-3 py-1.5">{c.creator || "–"}</td>
                      <td className="max-w-40 truncate px-3 py-1.5">{c.model}</td>
                      <td className="px-3 py-1.5 font-data">{num(c.tokensIn)} / {num(c.tokensOut)}</td>
                      <td className="px-3 py-1.5 font-data">{usd(c.costMicro)}</td>
                      <td className="px-3 py-1.5 font-data">{(c.ms / 1000).toFixed(1)}</td>
                      <td className="px-3 py-1.5">{c.error ? <Badge variant="destructive">Error</Badge> : <Badge variant="outline">OK</Badge>}</td>
                    </tr>
                  ))}
                  {calls.length === 0 && <tr><td colSpan={9} className="p-4 text-center text-muted-foreground">No calls yet</td></tr>}
                </tbody>
              </table>
            </div>
            {calls.length >= 50 && <Button variant="outline" size="sm" className="mx-auto" onClick={more}>Load more</Button>}
          </div>
        )}
      </div>
      <Sheet open={!!open} onOpenChange={(o) => { if (!o) setOpen(null) }}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader><SheetTitle>{open?.call.kind} call #{open?.call.id}</SheetTitle></SheetHeader>
          {open && (
            <div className="grid gap-3 px-4 pb-6">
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
                ] as [string, string][]).map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="break-all font-data">{v}</dd></div>)}
              </dl>
              {open.call.error && <pre className="whitespace-pre-wrap rounded bg-destructive/10 p-2 text-xs text-destructive">{open.call.error}</pre>}
              {[["System prompt", open.system], ["User prompt", open.user], ["Answer", open.answer]].map(([t, v]) => (
                <div key={t}><div className="mb-1 text-xs font-medium text-muted-foreground">{t}</div>
                  <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded bg-muted p-2 text-xs">{v || "(removed after 14 days or empty)"}</pre></div>
              ))}
            </div>
          )}
        </SheetContent>
      </Sheet>
    </>
  )
}
