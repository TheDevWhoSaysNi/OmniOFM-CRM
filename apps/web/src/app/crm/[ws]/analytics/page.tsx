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
  chatters: { userId: string; name: string; messages: number; avgReplySec: number; hours: number; onShift: boolean; prevMessages: number; prevAvgReplySec: number; prevHours: number; salesCents: number }[]
  creators: { id: string; name: string; conversations: number; tipCents: number }[]
  earnings: { TipCents: number; PpvCents: number; PrevTipCents: number; PrevPpvCents: number }
}

const demoData: Data = {
  kpi: { tipCents: 1281000, conversations: 6, needsHuman: 2, unread: 6, creators: mockCreators.length, fanSpendCents: 530500 },
  series: revenueSeries.map((d) => ({ day: d.day, tipCents: d.tips * 100, fanMsgs: Math.round(d.ppv / 20), replies: Math.round(d.ppv / 22) })),
  chatters: chatterStats.map((c, i) => ({ userId: String(i), name: c.name, messages: c.msgs, avgReplySec: 60 + i * 30, hours: c.hours, onShift: i < 2, prevMessages: Math.round(c.msgs * 0.9), prevAvgReplySec: 80 + i * 30, prevHours: c.hours * 1.1, salesCents: c.msgs * 900 })),
  creators: mockCreators.map((c) => ({ id: c.id, name: c.name, conversations: Math.round(c.subs / 10), tipCents: c.revenue30d * 10 })),
  earnings: { TipCents: 1281000, PpvCents: 2150000, PrevTipCents: 1100000, PrevPpvCents: 2000000 },
}

const chartConfig = {
  fanMsgs: { label: "Fan messages", color: "var(--chart-1)" },
  replies: { label: "Replies", color: "var(--chart-2)" },
} satisfies ChartConfig

const money = (cents: number) => usd(Math.round(cents / 100))
const change = (now: number, prev: number) => (prev > 0 ? Math.round(((now - prev) / prev) * 100) : undefined)
type Split = { subscriptions: number; messages: number; posts: number; tips: number; referrals: number; total: number }
type Earnings = { current: Split; previous: Split; failed: string[] }
// Delta label for the chatter table: "▲ 12%" in green or "▼ 5%" in red. For reply time, lower is better.
function Delta({ now, prev, lowerIsBetter }: { now: number; prev: number; lowerIsBetter?: boolean }) {
  const pct = change(now, prev)
  if (pct === undefined || pct === 0) return null
  const good = lowerIsBetter ? pct < 0 : pct > 0
  return <span className={`ml-1.5 text-xs ${good ? "text-money" : "text-destructive"}`}>{pct > 0 ? "▲" : "▼"} {Math.abs(pct)}%</span>
}
const duration = (sec: number) =>
  sec <= 0 ? "—" : sec < 60 ? `${Math.round(sec)}s` : sec < 3600 ? `${Math.floor(sec / 60)}m ${Math.round(sec % 60)}s` : sec < 86400 ? `${Math.floor(sec / 3600)}h ${Math.round((sec % 3600) / 60)}m` : `${Math.floor(sec / 86400)}d ${Math.round((sec % 86400) / 3600)}h`

export default function AnalyticsPage() {
  const { user, workspace } = useWorkspace()
  const demo = workspace.id === "demo"
  const [days, setDays] = useState("30")
  const [data, setData] = useState<Data | null>(demo ? demoData : null)
  const [forbidden, setForbidden] = useState(false)
  const [earn, setEarn] = useState<Earnings | null>(null)

  const load = useCallback(() => {
    if (demo) return
    api<Data>(`/w/${workspace.slug}/analytics?days=${days}`)
      .then(setData)
      .catch((e) => (e instanceof ApiError && e.status === 403 ? setForbidden(true) : toast.error(e.message)))
  }, [demo, workspace.slug, days])
  useEffect(load, [load])
  // Real earnings by source straight from Fanvue; the cards below fall back to our own message data if this fails.
  useEffect(() => {
    if (demo) return
    setEarn(null)
    api<Earnings>(`/w/${workspace.slug}/earnings-summary?days=${days}`).then(setEarn).catch(() => {})
  }, [demo, workspace.slug, days])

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
            {earn && earn.current.total + earn.previous.total > 0 ? (
              <KpiStrip items={[
                { label: "Total earnings", value: money(earn.current.total), hint: `last ${days} days`, delta: change(earn.current.total, earn.previous.total) },
                { label: "Subscriptions", value: money(earn.current.subscriptions), delta: change(earn.current.subscriptions, earn.previous.subscriptions) },
                { label: "Posts", value: money(earn.current.posts), delta: change(earn.current.posts, earn.previous.posts) },
                { label: "Messages", value: money(earn.current.messages), delta: change(earn.current.messages, earn.previous.messages) },
                { label: "Tips", value: money(earn.current.tips), delta: change(earn.current.tips, earn.previous.tips) },
                { label: "Referrals", value: money(earn.current.referrals), delta: change(earn.current.referrals, earn.previous.referrals) },
              ]} />
            ) : (
            <KpiStrip items={[
              { label: "Total earnings", value: money(data.earnings.TipCents + data.earnings.PpvCents), hint: `last ${days} days`,
                delta: change(data.earnings.TipCents + data.earnings.PpvCents, data.earnings.PrevTipCents + data.earnings.PrevPpvCents) },
              { label: "Messages (PPV)", value: money(data.earnings.PpvCents), hint: "unlocked",
                delta: change(data.earnings.PpvCents, data.earnings.PrevPpvCents) },
              { label: "Tips", value: money(data.earnings.TipCents), hint: "vs. previous period",
                delta: change(data.earnings.TipCents, data.earnings.PrevTipCents) },
            ]} />
            )}
            {earn && (earn.failed ?? []).length > 0 && <p className="text-xs text-muted-foreground">Fanvue earnings could not be loaded for {earn.failed.length} creator(s); their numbers are missing from the cards above.</p>}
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
            <Card>
              <CardHeader><CardTitle>Leaderboard</CardTitle><CardDescription>Ranked by sales (unlocked PPV and tips on messages they sent) in the last {days} days</CardDescription></CardHeader>
              <CardContent className="grid gap-2">
                {data.chatters.filter((c) => c.messages > 0 || c.salesCents > 0).length === 0 && <p className="text-sm text-muted-foreground">No chatter activity in this period.</p>}
                {data.chatters.filter((c) => c.messages > 0 || c.salesCents > 0).slice().sort((a, b) => b.salesCents - a.salesCents || b.messages - a.messages).map((c, i) => (
                  <div key={c.userId} className="flex items-center gap-3 text-sm">
                    <span className={`flex size-6 items-center justify-center rounded-full text-xs font-semibold ${i === 0 ? "bg-amber-400/30 text-amber-700" : "bg-muted"}`}>{i + 1}</span>
                    <span className="flex-1 truncate font-medium">{c.name}</span>
                    <span className="text-muted-foreground">{c.messages.toLocaleString()} msgs · {duration(c.avgReplySec)}</span>
                    <span className="w-20 text-right font-medium">{money(c.salesCents)}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-3">
              <Card className="py-0 lg:col-span-2">
                <CardHeader className="pt-4"><CardTitle>Chatter performance</CardTitle><CardDescription>Messages sent from the CRM, reply speed and shift hours, compared with the previous {days} days</CardDescription></CardHeader>
                <Table>
                  <TableHeader><TableRow><TableHead>Member</TableHead><TableHead>Messages</TableHead><TableHead>Avg. response</TableHead><TableHead>Hours</TableHead><TableHead /></TableRow></TableHeader>
                  <TableBody>
                    {data.chatters.map((c) => (
                      <TableRow key={c.userId}>
                        <TableCell className="font-medium">{c.name}</TableCell>
                        <TableCell>{c.messages.toLocaleString()}<Delta now={c.messages} prev={c.prevMessages} /></TableCell>
                        <TableCell>{duration(c.avgReplySec)}<Delta now={c.avgReplySec} prev={c.prevAvgReplySec} lowerIsBetter /></TableCell>
                        <TableCell>{c.hours.toFixed(1)}h<Delta now={c.hours} prev={c.prevHours} /></TableCell>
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
