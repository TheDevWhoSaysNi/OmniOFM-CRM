import Link from "next/link"
import { Bot, DollarSign, MessageCircle, UserRoundCheck, Users } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Progress } from "@/components/ui/progress"
import { PageBody, PageHeader } from "@/components/page-header"
import { StatCard } from "@/components/stat-card"
import { RevenueChart } from "@/components/revenue-chart"
import { PlatformBadge } from "@/components/platform-badge"
import { conversations, creatorById, creators, initials, usd } from "@/lib/mock"

export default async function Overview({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const handoffs = conversations.filter((c) => c.handoff)
  const total = creators.reduce((s, c) => s + c.revenue30d, 0)

  return (
    <>
      <PageHeader title="Overview" />
      <PageBody>
        <div>
          <h2 className="font-display text-3xl font-bold tracking-tight">Good evening, Ryan</h2>
          <p className="text-muted-foreground">Here&apos;s what&apos;s happening across your agency today.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard title="Today's earnings" value="$7,720" delta={12.4} icon={DollarSign} hint="vs. yesterday" />
          <StatCard title="Active chats" value="184" delta={5.1} icon={MessageCircle} hint="last hour" />
          <StatCard title="Needs human" value={String(handoffs.length)} icon={UserRoundCheck} hint="bot handoffs waiting" />
          <StatCard title="Chatters on shift" value="2 / 4" icon={Users} hint="Mia, Jay" />
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Revenue</CardTitle>
              <CardDescription>Last 14 days · all creators · all platforms</CardDescription>
            </CardHeader>
            <CardContent><RevenueChart /></CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div className="space-y-1.5">
                <CardTitle>Needs human</CardTitle>
                <CardDescription>Bot handed these off</CardDescription>
              </div>
              <Button size="sm" variant="outline" asChild><Link href={`/crm/${ws}/inbox`}>Open inbox</Link></Button>
            </CardHeader>
            <CardContent className="grid gap-3">
              {handoffs.map((c) => (
                <Link key={c.id} href={`/crm/${ws}/inbox`} className="flex items-center gap-3 rounded-lg border p-3 hover:bg-muted/50">
                  <Avatar className="size-9"><AvatarFallback>{initials(c.fan)}</AvatarFallback></Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between text-sm"><span className="font-medium">{c.fan}</span><span className="text-xs text-muted-foreground">{c.time}</span></div>
                    <p className="truncate text-xs text-muted-foreground">{c.last}</p>
                    <p className="text-xs text-muted-foreground">via {creatorById(c.creatorId).name}</p>
                  </div>
                </Link>
              ))}
              <div className="flex items-center gap-3 rounded-lg bg-muted/50 p-3 text-sm">
                <Bot className="size-4 text-muted-foreground" />
                <span className="flex-1">Chatbot credits</span>
                <span className="font-medium">12,480</span>
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Creators · last 30 days</CardTitle>
            <CardDescription>Total {usd(total)}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            {creators.map((c) => (
              <div key={c.id} className="flex items-center gap-4">
                <Avatar className="size-9"><AvatarFallback>{initials(c.name)}</AvatarFallback></Avatar>
                <div className="w-40 min-w-0">
                  <div className="truncate text-sm font-medium">{c.name}</div>
                  <div className="text-xs text-muted-foreground">{c.subs.toLocaleString()} subs</div>
                </div>
                <PlatformBadge platform={c.platform} className="hidden sm:inline-flex" />
                <Progress value={(c.revenue30d / creators[0].revenue30d) * 100} className="hidden flex-1 md:block" />
                <div className="font-data ml-auto w-24 text-right">{usd(c.revenue30d)}</div>
                <Badge variant={c.bot ? "default" : "outline"} className="hidden lg:inline-flex">{c.bot ? "Bot on" : "Bot off"}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      </PageBody>
    </>
  )
}
