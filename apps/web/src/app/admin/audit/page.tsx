"use client"

import { useCallback, useEffect, useState } from "react"
import { RefreshCw } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api } from "@/lib/api"

type Entry = { id: number; at: string; workspace: string; user: string; action: string; ip: string; detail: string }
type Filters = { ws: string; user: string; action: string }
type Opts = { workspaces: { id: string; name: string }[]; users: { id: string; name: string }[]; actions: { id: string; name: string }[] }

const ALL = "all"

function pretty(detail: string) {
  try {
    const v = JSON.parse(detail || "{}")
    return Object.keys(v).length ? JSON.stringify(v, null, 2) : "—"
  } catch {
    return detail || "—"
  }
}

// Super admin: every recorded action across all workspaces (logins, invites, roles, connections, vault).
export default function AdminAuditPage() {
  const [entries, setEntries] = useState<Entry[]>([])
  const [loading, setLoading] = useState(true)
  const [denied, setDenied] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [f, setF] = useState<Filters>({ ws: "", user: "", action: "" })
  const [opts, setOpts] = useState<Opts>({ workspaces: [], users: [], actions: [] })
  const [open, setOpen] = useState<Entry | null>(null)
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString()

  const load = useCallback(() => {
    setLoading(true)
    api<{ entries: Entry[] }>(`/admin/audit?${qs}`)
      .then((d) => setEntries(d.entries))
      .catch(() => setDenied(true))
      .finally(() => { setLoading(false); setRefreshing(false) })
  }, [qs])
  const loadFilters = useCallback(() => {
    api<Opts>("/admin/audit/filters").then(setOpts).catch(() => {})
  }, [])

  useEffect(() => { loadFilters(); load() }, [loadFilters, load])

  const refresh = () => { setRefreshing(true); setDenied(false); loadFilters(); load() }
  async function more() {
    const d = await api<{ entries: Entry[] }>(`/admin/audit?${qs}&before=${entries[entries.length - 1]?.id}`)
    setEntries([...entries, ...d.entries])
  }
  const set = (key: keyof Filters) => (v: string) => setF({ ...f, [key]: v === ALL ? "" : v })
  const selects: { key: keyof Filters; label: string; items: { value: string; label: string }[] }[] = [
    { key: "ws", label: "All workspaces", items: opts.workspaces.map((o) => ({ value: o.id, label: o.name })) },
    { key: "user", label: "All users", items: opts.users.map((o) => ({ value: o.id, label: o.name })) },
    { key: "action", label: "All actions", items: opts.actions.map((o) => ({ value: o.id, label: o.name })) },
  ]

  return (
    <>
      <header className="border-b px-4 py-2">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h1 className="font-display text-base font-bold">Super admin · Audit log</h1>
            <p className="text-xs text-muted-foreground">Logins, invites, roles, connections and vault changes</p>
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
        ) : (
          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-2">
              <CardTitle>Entries</CardTitle>
              <CardDescription className="text-xs">Click a row for the full detail</CardDescription>
              <CardAction><Badge variant="outline" className="font-data">{entries.length}</Badge></CardAction>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-1.5 border-b px-3 py-2">
              {selects.map((s) => (
                <Select key={s.key} value={f[s.key] || ALL} onValueChange={set(s.key)}>
                  <SelectTrigger size="sm" className="h-7 max-w-44 px-2 text-xs" aria-label={s.label}>
                    <SelectValue placeholder={s.label} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>{s.label}</SelectItem>
                    {s.items.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              ))}
              {(f.ws || f.user || f.action) && (
                <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setF({ ws: "", user: "", action: "" })}>Clear</Button>
              )}
            </CardContent>
            <CardContent className="overflow-x-auto p-0 [&_td]:py-1 [&_th]:h-7">
              {loading && entries.length === 0 ? (
                <div className="grid gap-2 p-3"><Skeleton className="h-5 w-full" /><Skeleton className="h-5 w-full" /><Skeleton className="h-5 w-3/4" /></div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      {["Time", "Workspace", "User", "Action", "IP"].map((h) => (
                        <TableHead key={h} className="text-[11px]">{h}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {entries.map((e) => (
                      <TableRow key={e.id} className="cursor-pointer" onClick={() => setOpen(e)}>
                        <TableCell className="text-xs whitespace-nowrap">{new Date(e.at).toLocaleString()}</TableCell>
                        <TableCell className="text-xs">{e.workspace || "–"}</TableCell>
                        <TableCell className="text-xs">{e.user || "–"}</TableCell>
                        <TableCell className="text-xs font-medium">{e.action}</TableCell>
                        <TableCell className="font-data text-xs">{e.ip || "–"}</TableCell>
                      </TableRow>
                    ))}
                    {entries.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={5} className="py-6 text-center text-xs text-muted-foreground">No entries yet</TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              )}
            </CardContent>
            {entries.length >= 100 && (
              <CardContent className="flex justify-center py-2">
                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={more}>Load more</Button>
              </CardContent>
            )}
          </Card>
        )}
      </div>
      <Sheet open={!!open} onOpenChange={(o) => { if (!o) setOpen(null) }}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{open?.action}</SheetTitle>
            <SheetDescription>Audit entry #{open?.id}</SheetDescription>
          </SheetHeader>
          {open && (
            <div className="grid gap-3 px-4 pb-6">
              <Card className="gap-2 py-3">
                <CardContent>
                  <dl className="grid grid-cols-[7rem_1fr] gap-x-2 gap-y-1 text-xs">
                    {([
                      ["Time", new Date(open.at).toLocaleString()],
                      ["Workspace", open.workspace || "–"],
                      ["User", open.user || "–"],
                      ["Action", open.action],
                      ["IP", open.ip || "–"],
                    ] as [string, string][]).map(([k, v]) => (
                      <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="break-all font-data">{v}</dd></div>
                    ))}
                  </dl>
                </CardContent>
              </Card>
              <Card className="gap-2 py-3">
                <CardHeader className="px-4 py-0"><CardTitle>Detail</CardTitle></CardHeader>
                <CardContent>
                  <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-2 text-xs">{pretty(open.detail)}</pre>
                </CardContent>
              </Card>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </>
  )
}
