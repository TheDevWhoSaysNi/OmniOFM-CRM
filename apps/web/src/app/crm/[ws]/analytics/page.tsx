"use client"

import { useCallback, useEffect, useState } from "react"
import { Bar, BarChart, CartesianGrid, XAxis } from "recharts"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageBody, PageHeader } from "@/components/page-header"
import { KpiStrip } from "@/components/kpi-strip"
import { useWorkspace } from "@/components/workspace-provider"
import { api, ApiError } from "@/lib/api"
import { chatterStats, creators as mockCreators, revenueSeries, usd } from "@/lib/mock"

type Data = {
  kpi: { tipCents: number; conversations: number; needsHuman: number; unread: number; creators: number; fanSpendCents: number }
  series: { day: string; tipCents: number; fanMsgs: number; replies: number }[]
  chatters: { userId: string; name: string; messages: number; avgReplySec: number; hours: number; onShift: boolean }[]
  creators: { id: string; name: string; conversations: number; tipCents: number }[]
  earnings: { TipCents: number; PpvCents: number; PrevTipCents: number; PrevPpvCents: number }
}

const demoData: Data = {
  kpi: { tipCents: 1281000, conversations: 6, needsHuman: 2, unread: 6, creators: mockCreators.length, fanSpendCents: 530500 },
  series: revenueSeries.map((d) => ({ day: d.day, tipCents: d.tips * 100, fanMsgs: Math.round(d.ppv / 20), replies: Math.round(d.ppv / 22) })),
  chatters: chatterStats.map((c, i) => ({ userId: String(i), name: c.name, messages: c.msgs, avgReplySec: 60 + i * 30, hours: c.hours, onShift: i < 2 })),
  creators: mockCreators.map((c) => ({ id: c.id, name: c.name, conversations: Math.round(c.subs / 10), tipCents: c.revenue30d * 10 })),
  earnings: { TipCents: 1281000, PpvCents: 2150000, PrevTipCents: 1100000, PrevPpvCents: 2000000 },
}

const chartConfig = {
  fanMsgs: { label: "Fan messages", color: "var(--chart-1)" },
  replies: { label: "Replies", color: "var(--chart-2)" },
} satisfies ChartConfig

const money = (cents: number) => usd(Math.round(cents / 100))
const change = (now: number, prev: number) => (prev > 0 ? Math.round(((now - prev) / prev) * 100) : undefined)
const duration = (sec: number) => (sec <= 0 ? "—" : sec < 60 ? `${Math.round(sec)}s` : `${Math.floor(sec / 60)}m ${Math.round(sec % 60)}s`)

export default function AnalyticsPage() {
  const { user, workspace } = useWorkspace()
  const demo = workspace.id === "demo"
  const [days, setDays] = useState("30")
  const [data, setData] = useState<Data | null>(demo ? demoData : null)
  const [forbidden, setForbidden] = useState(false)

  const load = useCallback(() => {
    if (demo) return
    api<Data>(`/w/${workspace.slug}/analytics?days=${days}`)
      .then(setData)
      .catch((e) => (e instanceof ApiError && e.status === 403 ? setForbidden(true) : toast.error(e.message)))
  }, [demo, workspace.slug, days])
  useEffect(load, [load])

  const me = data?.chatters.find((c) => c.userId === user.id)
  async function toggleShift() {
    if (demo) return
    try {
      await api(`/w/${workspace.slug}/shift`, { method: "POST", body: { on: !me?.onShift } })
      toast.success(me?.onShift ? "Clocked out" : "Clocked in")
      load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update shift")
    }
  }

  return (
    <>
      <PageHeader title="Analytics" description="Tips, activity and chatter performance">
        {!forbidden && (
          <Button size="sm" variant={me?.onShift ? "default" : "outline"} className="h-8" onClick={toggleShift}>
            {me?.onShift ? "On shift · clock out" : "Clock in"}
          </Button>
        )}
        <Tabs value={days} onValueChange={setDays}><TabsList><TabsTrigger value="7">7d</TabsTrigger><TabsTrigger value="30">30d</TabsTrigger><TabsTrigger value="90">90d</TabsTrigger></TabsList></Tabs>
      </PageHeader>
      <PageBody>
        {forbidden ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Analytics is for managers and admins only.</p>
        ) : !data ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Loading…</p>
        ) : (
          <>
            <KpiStrip items={[
              { label: "Total earnings", value: money(data.earnings.TipCents + data.earnings.PpvCents), hint: `last ${days} days`,
                delta: change(data.earnings.TipCents + data.earnings.PpvCents, data.earnings.PrevTipCents + data.earnings.PrevPpvCents) },
              { label: "Messages (PPV)", value: money(data.earnings.PpvCents), hint: "unlocked",
                delta: change(data.earnings.PpvCents, data.earnings.PrevPpvCents) },
              { label: "Tips", value: money(data.earnings.TipCents), hint: "vs. previous period",
                delta: change(data.earnings.TipCents, data.earnings.PrevTipCents) },
            ]} />
            <KpiStrip items={[
              { label: "Fan lifetime spend", value: money(data.kpi.fanSpendCents), hint: "all conversations" },
              { label: "Conversations", value: data.kpi.conversations.toLocaleString(), hint: `${data.kpi.unread} unread` },
              { label: "Needs human", value: String(data.kpi.needsHuman), alert: data.kpi.needsHuman > 0, hint: "paused or handed off" },
              { label: "Active creators", value: String(data.kpi.creators) },
            ]} />
            <Card>
              <CardHeader><CardTitle>Message activity</CardTitle><CardDescription>Daily fan messages vs. replies (chatters, creators and bot)</CardDescription></CardHeader>
              <CardContent>
                <ChartContainer config={chartConfig} className="h-[220px] w-full">
                  <BarChart data={data.series}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <ChartLegend content={<ChartLegendContent />} />
                    <Bar dataKey="fanMsgs" fill="var(--color-fanMsgs)" radius={2} />
                    <Bar dataKey="replies" fill="var(--color-replies)" radius={2} />
                  </BarChart>
                </ChartContainer>
              </CardContent>
            </Card>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-3">
              <Card className="py-0 lg:col-span-2">
                <CardHeader className="pt-4"><CardTitle>Chatter performance</CardTitle><CardDescription>Messages sent from the CRM, reply speed and shift hours</CardDescription></CardHeader>
                <Table>
                  <TableHeader><TableRow><TableHead>Member</TableHead><TableHead>Messages</TableHead><TableHead>Avg. response</TableHead><TableHead>Hours</TableHead><TableHead /></TableRow></TableHeader>
                  <TableBody>
                    {data.chatters.map((c) => (
                      <TableRow key={c.userId}>
                        <TableCell className="font-medium">{c.name}</TableCell>
                        <TableCell>{c.messages.toLocaleString()}</TableCell>
                        <TableCell>{duration(c.avgReplySec)}</TableCell>
                        <TableCell>{c.hours.toFixed(1)}h</TableCell>
                        <TableCell className="text-right">{c.onShift && <Badge variant="outline" className="bg-emerald-500/10 text-emerald-700">On shift</Badge>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
              <Card>
                <CardHeader><CardTitle>Creators</CardTitle><CardDescription>Tips in period</CardDescription></CardHeader>
                <CardContent className="grid gap-3">
                  {data.creators.length === 0 && <p className="text-sm text-muted-foreground">No creators connected yet.</p>}
                  {data.creators.map((c) => (
                    <div key={c.id} className="flex items-center gap-3 text-sm">
                      <span className="flex-1 font-medium">{c.name}</span>
                      <span className="text-muted-foreground">{c.conversations} chats</span>
                      <span>{money(c.tipCents)}</span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </PageBody>
    </>
  )
}
