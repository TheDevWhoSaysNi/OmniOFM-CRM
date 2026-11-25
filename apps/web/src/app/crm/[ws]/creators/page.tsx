import { Plus } from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageBody, PageHeader } from "@/components/page-header"
import { PlatformBadge } from "@/components/platform-badge"
import { KpiStrip } from "@/components/kpi-strip"
import { creators, initials, usd } from "@/lib/mock"
import { cn } from "@/lib/utils"

const dot = { online: "bg-money", away: "bg-amber-500", offline: "bg-muted-foreground/40" } as Record<string, string>

export default function CreatorsPage() {
  return (
    <>
      <PageHeader title="Creators" description="Accounts, assigned chatters and bot automation">
        <Button size="sm" className="h-8"><Plus /> Add creator</Button>
      </PageHeader>
      <PageBody>
        <KpiStrip items={[
          { label: "Creators", value: String(creators.length) },
          { label: "Online now", value: String(creators.filter((c) => c.status === "online").length) },
          { label: "Total subscribers", value: creators.reduce((s, c) => s + c.subs, 0).toLocaleString() },
          { label: "30d revenue", value: usd(creators.reduce((s, c) => s + c.revenue30d, 0)) },
        ]} />
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow className="text-xs">
                <TableHead className="pl-4">Creator</TableHead><TableHead>Platform</TableHead><TableHead className="text-right">Subs</TableHead>
                <TableHead className="text-right">30d revenue</TableHead><TableHead>Assigned chatters</TableHead><TableHead className="pr-4 text-right">Bot</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {creators.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="pl-4">
                    <div className="flex items-center gap-2.5">
                      <div className="relative">
                        <Avatar className="size-8"><AvatarFallback className="text-xs">{initials(c.name)}</AvatarFallback></Avatar>
                        <span className={cn("absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-card", dot[c.status])} />
                      </div>
                      <div><div className="font-medium">{c.name}</div><div className="text-xs text-muted-foreground">{c.handle} · {c.status}</div></div>
                    </div>
                  </TableCell>
                  <TableCell><PlatformBadge platform={c.platform} /></TableCell>
                  <TableCell className="font-data text-right">{c.subs.toLocaleString()}</TableCell>
                  <TableCell className="font-data text-right text-money">{usd(c.revenue30d)}</TableCell>
                  <TableCell><div className="flex gap-1">{c.chatters.map((n) => <Badge key={n} variant="outline">{n}</Badge>)}</div></TableCell>
                  <TableCell className="pr-4 text-right"><Switch defaultChecked={c.bot} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </PageBody>
    </>
  )
}
