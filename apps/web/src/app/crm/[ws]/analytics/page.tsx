import { DollarSign, Percent, TrendingUp, Wallet } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageBody, PageHeader } from "@/components/page-header"
import { StatCard } from "@/components/stat-card"
import { RevenueChart } from "@/components/revenue-chart"
import { chatterStats, conversations, usd } from "@/lib/mock"

const sources = [["Subscriptions", 32860], ["PPV Messages", 54210], ["Tips", 12290], ["Posts", 3440]] as const

export default function AnalyticsPage() {
  const total = sources.reduce((s, [, v]) => s + v, 0)
  return (
    <>
      <PageHeader title="Analytics">
        <Tabs defaultValue="30d"><TabsList><TabsTrigger value="today">Today</TabsTrigger><TabsTrigger value="7d">7d</TabsTrigger><TabsTrigger value="30d">30d</TabsTrigger></TabsList></Tabs>
      </PageHeader>
      <PageBody>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard title="Gross revenue" value={usd(total)} delta={18.2} icon={DollarSign} hint="vs. last 30d" />
          <StatCard title="Net revenue" value={usd(Math.round(total * 0.8))} delta={17.9} icon={Wallet} hint="after platform fees" />
          <StatCard title="PPV conversion" value="31.4%" delta={4.2} icon={Percent} hint="sent → unlocked" />
          <StatCard title="ARPU" value="$8.40" delta={-1.3} icon={TrendingUp} hint="per subscriber" />
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader><CardTitle>Revenue by source</CardTitle><CardDescription>Daily, all creators</CardDescription></CardHeader>
            <CardContent><RevenueChart type="bar" /></CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Source breakdown</CardTitle><CardDescription>Last 30 days</CardDescription></CardHeader>
            <CardContent className="grid gap-4">
              {sources.map(([l, v]) => (
                <div key={l} className="space-y-1.5">
                  <div className="flex justify-between text-sm"><span>{l}</span><span className="font-medium">{usd(v)}</span></div>
                  <Progress value={(v / total) * 100} />
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="py-0 lg:col-span-2">
            <CardHeader className="pt-6"><CardTitle>Chatter performance</CardTitle><CardDescription>Synced with Agency QC shifts</CardDescription></CardHeader>
            <Table>
              <TableHeader><TableRow><TableHead>Chatter</TableHead><TableHead>Messages</TableHead><TableHead>Avg. response</TableHead><TableHead>PPV conv.</TableHead><TableHead>Hours</TableHead><TableHead className="text-right">Revenue</TableHead></TableRow></TableHeader>
              <TableBody>
                {chatterStats.map((c) => (
                  <TableRow key={c.name}>
                    <TableCell className="font-medium">{c.name}</TableCell>
                    <TableCell>{c.msgs.toLocaleString()}</TableCell>
                    <TableCell>{c.resp}</TableCell>
                    <TableCell>{Math.round((c.ppvUnlocked / c.ppvSent) * 100)}% <span className="text-xs text-muted-foreground">({c.ppvUnlocked}/{c.ppvSent})</span></TableCell>
                    <TableCell>{c.hours}h</TableCell>
                    <TableCell className="text-right font-medium">{usd(c.revenue)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Card>
            <CardHeader><CardTitle>Top spending fans</CardTitle></CardHeader>
            <CardContent className="grid gap-3">
              {[...conversations].sort((a, b) => b.spend - a.spend).slice(0, 5).map((c, i) => (
                <div key={c.id} className="flex items-center gap-3 text-sm">
                  <span className="w-4 text-muted-foreground">{i + 1}</span>
                  <span className="flex-1 font-medium">{c.fan}</span>
                  <span>{usd(c.spend)}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </PageBody>
    </>
  )
}
