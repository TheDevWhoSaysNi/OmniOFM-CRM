import { Plus } from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageBody, PageHeader } from "@/components/page-header"
import { PlatformBadge } from "@/components/platform-badge"
import { creators, initials, usd } from "@/lib/mock"
import { cn } from "@/lib/utils"

export default function CreatorsPage() {
  return (
    <>
      <PageHeader title="Creators"><Button size="sm"><Plus /> Add creator</Button></PageHeader>
      <PageBody>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {creators.map((c) => (
            <Card key={c.id} className="gap-3">
              <CardContent className="flex flex-col items-center gap-2 text-center">
                <div className="relative">
                  <Avatar className="size-16"><AvatarFallback className="text-lg">{initials(c.name)}</AvatarFallback></Avatar>
                  <span className={cn("absolute right-0.5 bottom-0.5 size-3.5 rounded-full border-2 border-background",
                    c.status === "online" ? "bg-emerald-500" : c.status === "away" ? "bg-amber-500" : "bg-muted-foreground")} />
                </div>
                <div className="font-semibold">{c.name}</div>
                <div className="text-sm text-muted-foreground">{c.handle}</div>
                <PlatformBadge platform={c.platform} />
                <div className="mt-2 grid w-full grid-cols-2 gap-2 text-sm">
                  <div className="rounded-md bg-muted/50 p-2"><div className="text-xs text-muted-foreground">Subs</div><div className="font-semibold">{c.subs.toLocaleString()}</div></div>
                  <div className="rounded-md bg-muted/50 p-2"><div className="text-xs text-muted-foreground">30d</div><div className="font-semibold">{usd(c.revenue30d)}</div></div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Creator</TableHead><TableHead>Platform</TableHead><TableHead>Assigned chatters</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Bot automation</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {creators.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.name}</TableCell>
                  <TableCell><PlatformBadge platform={c.platform} /></TableCell>
                  <TableCell><div className="flex gap-1">{c.chatters.map((n) => <Badge key={n} variant="outline">{n}</Badge>)}</div></TableCell>
                  <TableCell className="capitalize">{c.status}</TableCell>
                  <TableCell className="text-right"><Switch defaultChecked={c.bot} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </PageBody>
    </>
  )
}
