"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageBody, PageHeader } from "@/components/page-header"
import { KpiStrip } from "@/components/kpi-strip"
import { useWorkspace } from "@/components/workspace-provider"
import { api, ApiError } from "@/lib/api"

type Fan = { id: string; fan: string; creator: string; spendCents: number; status: string; subSince: string | null; renewsAt: string | null }

const DAY = 86_400_000
const money = (c: number) => `$${(c / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`
const length = (iso: string | null) => {
  if (!iso) return "—"
  const d = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / DAY))
  return d >= 30 ? `${Math.floor(d / 30)}mo ${d % 30}d` : `${d}d`
}

// Management view: fans ranked by spend with subscription status, from the synced Fanvue insights.
export default function SpendersPage() {
  const { workspace } = useWorkspace()
  const [fans, setFans] = useState<Fan[] | null>(null)
  const [status, setStatus] = useState("all")
  const [forbidden, setForbidden] = useState(false)

  useEffect(() => {
    if (workspace.id === "demo") { setFans([]); return }
    api<{ fans: Fan[] }>(`/w/${workspace.slug}/spender-report`)
      .then((d) => setFans(d.fans))
      .catch((e) => (e instanceof ApiError && e.status === 403 ? setForbidden(true) : toast.error(e.message)))
  }, [workspace.id, workspace.slug])

  const all = fans ?? []
  const subs = all.filter((f) => f.status === "subscriber")
  const renewing = subs.filter((f) => f.renewsAt && new Date(f.renewsAt).getTime() - Date.now() <= 7 * DAY)
  const shown = all.filter((f) => status === "all" || f.status === status)

  return (
    <>
      <PageHeader title="Spender report" description="Fans by spend and subscription">
        <Tabs value={status} onValueChange={setStatus}>
          <TabsList><TabsTrigger value="all">All</TabsTrigger><TabsTrigger value="subscriber">Subscribers</TabsTrigger><TabsTrigger value="expired">Expired</TabsTrigger></TabsList>
        </Tabs>
      </PageHeader>
      <PageBody>
        {forbidden ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">This page is for managers and admins only.</p>
        ) : !fans ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Loading…</p>
        ) : (
          <>
            <KpiStrip items={[
              { label: "Fans", value: all.length.toLocaleString() },
              { label: "Subscribers", value: subs.length.toLocaleString() },
              { label: "Expired", value: all.filter((f) => f.status === "expired").length.toLocaleString() },
              { label: "Renewing in 7 days", value: renewing.length.toLocaleString() },
              { label: "Lifetime spend", value: money(all.reduce((t, f) => t + f.spendCents, 0)) },
            ]} />
            <Card className="py-0">
              <CardHeader className="pt-4"><CardTitle>Top spenders</CardTitle><CardDescription>Top 500 fans by lifetime spend</CardDescription></CardHeader>
              <Table>
                <TableHeader><TableRow><TableHead>Fan</TableHead><TableHead>Creator</TableHead><TableHead>Spend</TableHead><TableHead>Status</TableHead><TableHead>Subscribed for</TableHead><TableHead>Renews</TableHead></TableRow></TableHeader>
                <TableBody>
                  {shown.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">No fans yet.</TableCell></TableRow>}
                  {shown.map((f) => (
                    <TableRow key={f.id}>
                      <TableCell className="font-medium">{f.fan}</TableCell>
                      <TableCell>{f.creator}</TableCell>
                      <TableCell className="font-data">{money(f.spendCents)}</TableCell>
                      <TableCell>{f.status ? <Badge variant="outline" className="capitalize">{f.status.replace("_", " ")}</Badge> : "—"}</TableCell>
                      <TableCell>{length(f.subSince)}</TableCell>
                      <TableCell>{f.renewsAt ? new Date(f.renewsAt).toLocaleDateString([], { month: "short", day: "numeric" }) : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </>
        )}
      </PageBody>
    </>
  )
}
