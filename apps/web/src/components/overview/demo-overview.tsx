import Link from "next/link"
import { AlertTriangle, ArrowRight, Bot, MessageSquare, Plug, RefreshCw, UserRoundCheck } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageBody, PageHeader } from "@/components/page-header"
import { KpiStrip } from "@/components/kpi-strip"
import { RevenueChart } from "@/components/revenue-chart"
import { PlatformBadge } from "@/components/platform-badge"
import { connections, conversations, creatorById, creators, initials, team, usd, workspace } from "@/lib/mock"

// Mock overview shown on /crm/demo.
export function DemoOverview({ ws }: { ws: string }) {
  const handoffs = conversations.filter((c) => c.handoff)
  const broken = connections.flatMap((g) => g.items).filter((c) => c.status === "Needs reconnect" || c.status === "Error")
  const onShift = team.filter((t) => t.status === "On shift")
  const total30 = creators.reduce((s, c) => s + c.revenue30d, 0)

  return (
    <>
      <PageHeader title="Overview" description="Today across all creators">
        <Badge variant="secondary" className="hidden gap-1 sm:inline-flex">
          <RefreshCw className="size-3" /> {workspace.mode === "agency" ? "Agency · Auto-sync on" : "Solo creator"}
        </Badge>
        <Button size="sm" className="h-8 bg-brand text-brand-foreground hover:bg-brand/90" asChild>
          <Link href={`/crm/${ws}/inbox`}><MessageSquare /> Open inbox</Link>
        </Button>
      </PageHeader>
      <PageBody>
        <KpiStrip items={[
          { label: "Earned today", value: "$7,720", delta: 12.4, hint: "vs. yesterday" },
          { label: "Last 30 days", value: usd(total30), delta: 18.2 },
          { label: "Active chats", value: "184", hint: "last hour" },
          { label: "Waiting for a human", value: String(handoffs.length), hint: "bot handoffs", alert: handoffs.length > 0 },
          { label: "Chatters on shift", value: `${onShift.length} / ${team.filter((t) => t.role === "Chatter").length}`, hint: onShift.map((t) => t.name.split(" ")[0]).join(", ") },
        ]} />

        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Revenue · last 14 days</CardTitle>
              <Button variant="ghost" size="sm" className="h-7 text-xs" asChild><Link href={`/crm/${ws}/analytics`}>Analytics <ArrowRight /></Link></Button>
            </CardHeader>
            <CardContent><RevenueChart /></CardContent>
          </Card>

          {/* Action list: the things someone should do now */}
          <Card className="gap-0 pb-0">
            <CardHeader className="flex flex-row items-center justify-between border-b pb-3">
              <CardTitle>Needs attention</CardTitle>
              <Badge className="bg-brand text-brand-foreground">{handoffs.length + broken.length}</Badge>
            </CardHeader>
            <ul className="divide-y text-sm">
              {handoffs.map((c) => (
                <li key={c.id}>
                  <Link href={`/crm/${ws}/inbox`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/60">
                    <UserRoundCheck className="size-4 shrink-0 text-brand" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate"><span className="font-medium">{c.fan}</span> needs a reply</div>
                      <div className="truncate text-xs text-muted-foreground">{creatorById(c.creatorId).name} · “{c.last}”</div>
                    </div>
                    <span className="text-xs text-muted-foreground">{c.time}</span>
                  </Link>
                </li>
              ))}
              {broken.map((c) => (
                <li key={c.name}>
                  <Link href={`/crm/${ws}/connections`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/60">
                    {c.status === "Error" ? <AlertTriangle className="size-4 shrink-0 text-destructive" /> : <Plug className="size-4 shrink-0 text-amber-600" />}
                    <div className="min-w-0 flex-1">
                      <div className="truncate"><span className="font-medium">{c.name}</span> {c.status === "Error" ? "is failing" : "needs reconnecting"}</div>
                      <div className="truncate text-xs text-muted-foreground">Last synced {c.synced}</div>
                    </div>
                  </Link>
                </li>
              ))}
              <li>
                <Link href={`/crm/${ws}/billing`} className="flex items-center gap-3 bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground hover:bg-muted/70">
                  <Bot className="size-4" />
                  <span>Chatbot credits</span>
                  <span className="font-data ml-auto font-medium text-foreground">{workspace.chatbotCredits.toLocaleString()}</span>
                  <span className="text-brand">Top up</span>
                </Link>
              </li>
            </ul>
          </Card>
        </div>

        <Card className="gap-0 pb-0">
          <CardHeader className="flex flex-row items-center justify-between border-b pb-3">
            <div>
              <CardTitle>Creators</CardTitle>
              <p className="mt-0.5 text-xs text-muted-foreground">New agency creators sync automatically into CRM &amp; linked Chatbot</p>
            </div>
            <Button variant="ghost" size="sm" className="h-7 text-xs" asChild><Link href={`/crm/${ws}/connections`}>Connections <ArrowRight /></Link></Button>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow className="text-xs">
                <TableHead className="pl-4">Creator</TableHead><TableHead>Platform</TableHead><TableHead className="hidden sm:table-cell">Synced via</TableHead><TableHead className="text-right">Subs</TableHead>
                <TableHead className="text-right">30d revenue</TableHead><TableHead className="hidden md:table-cell">Chatters</TableHead><TableHead className="pr-4 text-right">Bot</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {creators.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="pl-4">
                    <Link href={`/crm/${ws}/inbox`} className="flex items-center gap-2.5 hover:underline">
                      <Avatar className="size-7"><AvatarFallback className="text-[10px]">{initials(c.name)}</AvatarFallback></Avatar>
                      <span className="font-medium">{c.name}</span>
                    </Link>
                  </TableCell>
                  <TableCell><PlatformBadge platform={c.platform} /></TableCell>
                  <TableCell className="hidden text-xs text-muted-foreground sm:table-cell">{c.syncSource}</TableCell>
                  <TableCell className="font-data text-right">{c.subs.toLocaleString()}</TableCell>
                  <TableCell className="font-data text-right text-money">{usd(c.revenue30d)}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{c.chatters.join(", ")}</TableCell>
                  <TableCell className="pr-4 text-right text-xs">
                    {c.botState === "On" ? <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">On</Badge>
                      : c.botState === "Paused (handoff)" ? <Badge variant="secondary" className="bg-amber-500/10 text-amber-700 dark:text-amber-300">Paused</Badge>
                      : <span className="text-muted-foreground">Off</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </PageBody>
    </>
  )
}
