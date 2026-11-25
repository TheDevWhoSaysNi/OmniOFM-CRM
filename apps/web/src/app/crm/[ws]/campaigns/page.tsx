import { Clock, Plus, Send } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { PageBody, PageHeader } from "@/components/page-header"
import { campaigns, creators, scripts, usd } from "@/lib/mock"

function NewCampaign() {
  return (
    <Dialog>
      <DialogTrigger asChild><Button size="sm" className="h-8"><Plus /> New mass DM</Button></DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>New mass message</DialogTitle><DialogDescription>Send to a fan segment, with optional PPV.</DialogDescription></DialogHeader>
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2"><Label>Creator</Label>
              <Select defaultValue="c1"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent>{creators.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select>
            </div>
            <div className="grid gap-2"><Label>Segment</Label>
              <Select defaultValue="all"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{["All subs", "Expired", "Non-spenders", "VIPs", "Online now"].map((s) => <SelectItem key={s} value={s === "All subs" ? "all" : s}>{s}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-2"><Label>Message</Label><Textarea placeholder="Hey babe, I've got something special for you tonight…" /></div>
          <div className="grid grid-cols-3 gap-3">
            <div className="grid gap-2"><Label>PPV price</Label><Input placeholder="$0" /></div>
            <div className="grid gap-2"><Label>Send at</Label><Input type="datetime-local" /></div>
            <div className="grid gap-2"><Label>Unsend after</Label><Input placeholder="24h" /></div>
          </div>
        </div>
        <DialogFooter><Button variant="outline">Save draft</Button><Button><Send /> Schedule</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const statusVariant = { Sent: "default", Scheduled: "secondary", Draft: "outline" } as const

export default function CampaignsPage() {
  return (
    <>
      <PageHeader title="Campaigns" description="Mass DMs and saved scripts"><NewCampaign /></PageHeader>
      <PageBody>
        <Tabs defaultValue="mass">
          <TabsList><TabsTrigger value="mass">Mass DMs</TabsTrigger><TabsTrigger value="scripts">Scripts</TabsTrigger></TabsList>
          <TabsContent value="mass" className="mt-4">
            <Card className="py-0">
              <Table>
                <TableHeader><TableRow><TableHead>Campaign</TableHead><TableHead>Segment</TableHead><TableHead>Sent</TableHead><TableHead>Unlocked</TableHead><TableHead>Revenue</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                <TableBody>
                  {campaigns.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell><div className="font-medium">{c.name}</div><div className="text-xs text-muted-foreground">{c.creator} · {c.when}</div></TableCell>
                      <TableCell><Badge variant="outline">{c.segment}</Badge></TableCell>
                      <TableCell>{c.sent.toLocaleString()}</TableCell>
                      <TableCell>{c.unlocked} {c.sent > 0 && <span className="text-xs text-muted-foreground">({Math.round((c.unlocked / c.sent) * 100)}%)</span>}</TableCell>
                      <TableCell className="font-medium">{usd(c.revenue)}</TableCell>
                      <TableCell><Badge variant={statusVariant[c.status as keyof typeof statusVariant]}>{c.status === "Scheduled" && <Clock />}{c.status}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </TabsContent>
          <TabsContent value="scripts" className="mt-4 grid gap-4 md:grid-cols-2">
            {scripts.map((s) => (
              <Card key={s.id}>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle><code>{s.shortcut}</code></CardTitle>
                    <Badge variant="secondary">{s.category}</Badge>
                  </div>
                  <CardDescription>{s.price ? `Suggested PPV $${s.price}` : "Text only"}</CardDescription>
                </CardHeader>
                <CardContent className="text-sm">{s.body}</CardContent>
              </Card>
            ))}
            <button className="flex min-h-32 items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground hover:bg-muted/40"><Plus className="mr-1 size-4" /> New script</button>
          </TabsContent>
        </Tabs>
      </PageBody>
    </>
  )
}
