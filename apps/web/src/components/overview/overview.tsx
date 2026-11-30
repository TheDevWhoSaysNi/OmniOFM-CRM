"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowRight, Loader2, MessageSquare, Plug, UserRoundCheck } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageBody, PageHeader } from "@/components/page-header"
import { KpiStrip } from "@/components/kpi-strip"
import { RevenueChart } from "@/components/revenue-chart"
import { DemoOverview } from "@/components/overview/demo-overview"
import { useWorkspace } from "@/components/workspace-provider"
import { api, ApiError } from "@/lib/api"

type Analytics = {
  kpi: { tipCents: number; conversations: number; needsHuman: number; unread: number; creators: number; fanSpendCents: number }
  series: { day: string; tipCents: number; fanMsgs: number; replies: number }[]
  chatters: { userId: string; name: string; messages: number; onShift: boolean }[]
  creators: { id: string; name: string; conversations: number; tipCents: number }[]
}
type Conv = { id: string; fanName: string; fanHandle: string; creatorName: string; lastMessage: string; lastMessageAt: string | null; needsHuman: boolean; automationPaused: boolean }

const money = (cents: number) => "$" + Math.round(cents / 100).toLocaleString("en-US")

export function Overview({ ws }: { ws: string }) {
  const { workspace } = useWorkspace()
  if (workspace.id === "demo") return <DemoOverview ws={ws} />
  return <LiveOverview ws={ws} />
}

function LiveOverview({ ws }: { ws: string }) {
  const { workspace } = useWorkspace()
  const base = `/w/${workspace.slug}`
  const [data, setData] = useState<Analytics | null>(null)
  const [human, setHuman] = useState<Conv[]>([])
  const [forbidden, setForbidden] = useState(false)

  useEffect(() => {
    api<Analytics>(`${base}/analytics?days=30`)
      .then(setData)
      .catch((e) => { if (e instanceof ApiError && e.status === 403) setForbidden(true) })
    api<{ conversations: Conv[] }>(`${base}/conversations?filter=human`).then((d) => setHuman(d.conversations.slice(0, 8))).catch(() => {})
  }, [base])

  const header = (
    <PageHeader title="Overview" description={workspace.kind === "agency" ? "Agency" : "Solo creator"}>
      <Button size="sm" className="h-8 bg-brand text-brand-foreground hover:bg-brand/90" asChild>
        <Link href={`/crm/${ws}/inbox`}><MessageSquare /> Open inbox</Link>
      </Button>
    </PageHeader>
  )

  if (forbidden)
    return (
      <>
        {header}
        <PageBody>
          <Card>
            <CardHeader><CardTitle>Welcome back</CardTitle></CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Your chats are in the inbox. <Link href={`/crm/${ws}/inbox`} className="font-medium text-foreground underline">Go to Inbox</Link>
            </CardContent>
          </Card>
        </PageBody>
      </>
    )

  if (!data)
    return <>{header}<PageBody><Loader2 className="mx-auto mt-10 size-5 animate-spin text-muted-foreground" /></PageBody></>

  const { kpi } = data
  const onShift = data.chatters.filter((c) => c.onShift)

  if (kpi.creators === 0)
    return (
      <>
        {header}
        <PageBody>
          <Card>
            <CardHeader><CardTitle>Connect your first platform</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <p>Connect Fanvue to sync your creators and chats. {workspace.kind === "agency" && "With an agency login, all your creators sync automatically."}</p>
              <Button asChild><Link href={`/crm/${ws}/connections`}><Plug /> Go to Connections</Link></Button>
            </CardContent>
          </Card>
        </PageBody>
      </>
    )

  return (
    <>
      {header}
      <PageBody>
        <KpiStrip items={[
          { label: "Tips · last 30 days", value: money(kpi.tipCents) },
          { label: "Fan lifetime spend", value: money(kpi.fanSpendCents), hint: "all synced fans" },
          { label: "Conversations", value: kpi.conversations.toLocaleString(), hint: `${kpi.unread} unread` },
          { label: "Waiting for a human", value: String(kpi.needsHuman), alert: kpi.needsHuman > 0 },
          { label: "Chatters on shift", value: String(onShift.length), hint: onShift.map((c) => c.name.split(" ")[0]).join(", ") },
        ]} />

        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Tips · last 30 days</CardTitle>
              <Button variant="ghost" size="sm" className="h-7 text-xs" asChild><Link href={`/crm/${ws}/analytics`}>Analytics <ArrowRight /></Link></Button>
            </CardHeader>
            <CardContent><RevenueChart tips={data.series.map((d) => ({ day: d.day, tips: d.tipCents / 100 }))} /></CardContent>
          </Card>

          <Card className="gap-0 pb-0">
            <CardHeader className="flex flex-row items-center justify-between border-b pb-3">
              <CardTitle>Needs attention</CardTitle>
              <Badge className="bg-brand text-brand-foreground">{human.length}</Badge>
            </CardHeader>
            <ul className="divide-y text-sm">
              {human.length === 0 && <li className="px-4 py-6 text-center text-muted-foreground">Nothing waiting. 🎉</li>}
              {human.map((c) => (
                <li key={c.id}>
                  <Link href={`/crm/${ws}/inbox`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/60">
                    <UserRoundCheck className="size-4 shrink-0 text-brand" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate"><span className="font-medium">{c.fanName || c.fanHandle}</span> needs a reply</div>
                      <div className="truncate text-xs text-muted-foreground">{c.creatorName} · “{c.lastMessage}”</div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <Card className="gap-0 pb-0">
          <CardHeader className="flex flex-row items-center justify-between border-b pb-3">
            <CardTitle>Creators</CardTitle>
            <Button variant="ghost" size="sm" className="h-7 text-xs" asChild><Link href={`/crm/${ws}/connections`}>Connections <ArrowRight /></Link></Button>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow className="text-xs">
                <TableHead className="pl-4">Creator</TableHead><TableHead className="text-right">Conversations</TableHead><TableHead className="pr-4 text-right">Tips · 30d</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.creators.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="pl-4 font-medium">{c.name}</TableCell>
                  <TableCell className="font-data text-right">{c.conversations.toLocaleString()}</TableCell>
                  <TableCell className="font-data pr-4 text-right text-money">{money(c.tipCents)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </PageBody>
    </>
  )
}
