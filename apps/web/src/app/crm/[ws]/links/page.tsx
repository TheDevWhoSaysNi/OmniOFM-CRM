"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageBody, PageHeader } from "@/components/page-header"
import { KpiStrip } from "@/components/kpi-strip"
import { useWorkspace } from "@/components/workspace-provider"
import { api, ApiError } from "@/lib/api"

type Link = { creator: string; name: string; platform: string; url: string; clicks: number; subscribers: number; followers: number; earningsCents: number; createdAt: string }

const money = (c: number) => `$${(c / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`

// Management view: Fanvue tracking links, so you can see which traffic source brings in subscribers and money.
export default function TrackingLinksPage() {
  const { workspace } = useWorkspace()
  const [links, setLinks] = useState<Link[] | null>(null)
  const [failed, setFailed] = useState<string[]>([])
  const [forbidden, setForbidden] = useState(false)

  useEffect(() => {
    if (workspace.id === "demo") { setLinks([]); return }
    api<{ links: Link[]; failed: string[] }>(`/w/${workspace.slug}/tracking-links`)
      .then((d) => { setLinks((d.links ?? []).sort((a, b) => b.earningsCents - a.earningsCents)); setFailed(d.failed ?? []) })
      .catch((e) => (e instanceof ApiError && e.status === 403 ? setForbidden(true) : toast.error(e.message)))
  }, [workspace.id, workspace.slug])

  const all = links ?? []
  const clicks = all.reduce((t, l) => t + l.clicks, 0)
  const subs = all.reduce((t, l) => t + l.subscribers, 0)

  return (
    <>
      <PageHeader title="Tracking links" description="Revenue by traffic source" />
      <PageBody>
        {forbidden ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">This page is for managers and admins only.</p>
        ) : !links ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Loading…</p>
        ) : (
          <>
            {failed.length > 0 && (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
                Could not load links for: {failed.join(" · ")}
              </p>
            )}
            <KpiStrip items={[
              { label: "Links", value: all.length.toLocaleString() },
              { label: "Clicks", value: clicks.toLocaleString() },
              { label: "New subscribers", value: subs.toLocaleString() },
              { label: "Earnings from links", value: money(all.reduce((t, l) => t + l.earningsCents, 0)) },
              { label: "Click to subscriber", value: clicks ? `${((subs / clicks) * 100).toFixed(1)}%` : "—" },
            ]} />
            <Card className="py-0">
              <CardHeader className="pt-4"><CardTitle>Links by earnings</CardTitle><CardDescription>From your Fanvue tracking links</CardDescription></CardHeader>
              <Table>
                <TableHeader><TableRow><TableHead>Link</TableHead><TableHead>Creator</TableHead><TableHead>Source</TableHead><TableHead>Clicks</TableHead><TableHead>Subscribers</TableHead><TableHead>Followers</TableHead><TableHead>Earnings</TableHead></TableRow></TableHeader>
                <TableBody>
                  {all.length === 0 && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">No tracking links yet.</TableCell></TableRow>}
                  {all.map((l, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-medium">{l.name}</TableCell>
                      <TableCell>{l.creator}</TableCell>
                      <TableCell><Badge variant="outline" className="capitalize">{l.platform || "other"}</Badge></TableCell>
                      <TableCell>{l.clicks.toLocaleString()}</TableCell>
                      <TableCell>{l.subscribers.toLocaleString()}</TableCell>
                      <TableCell>{l.followers.toLocaleString()}</TableCell>
                      <TableCell className="font-data">{money(l.earningsCents)}</TableCell>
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
