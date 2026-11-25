import { Bot, Check, CreditCard, ExternalLink } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageBody, PageHeader } from "@/components/page-header"

export default function BillingPage() {
  return (
    <>
      <PageHeader title="Billing" />
      <PageBody>
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Pro plan</CardTitle><Badge>Active</Badge>
              </div>
              <CardDescription>$149 / month · renews Dec 12, 2026</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2"><div className="flex justify-between text-sm"><span>Creators</span><span className="font-medium">4 / 10</span></div><Progress value={40} /></div>
              <div className="space-y-2"><div className="flex justify-between text-sm"><span>Team seats</span><span className="font-medium">6 / 15</span></div><Progress value={40} /></div>
              <ul className="grid gap-1.5 text-sm text-muted-foreground sm:col-span-2 sm:grid-cols-2">
                {["Unified inbox", "Mass DMs & campaigns", "Chatter analytics", "Chatbot bridge"].map((f) => <li key={f} className="flex items-center gap-2"><Check className="size-4 text-money" />{f}</li>)}
              </ul>
            </CardContent>
            <CardFooter className="gap-2"><Button>Upgrade to Agency</Button><Button variant="outline">Change plan</Button></CardFooter>
          </Card>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Bot className="size-4" /> Chatbot credits</CardTitle><CardDescription>Shared with OmniOFM Chatbot</CardDescription></CardHeader>
            <CardContent>
              <div className="text-3xl font-bold">12,480</div>
              <p className="text-sm text-muted-foreground">≈ 9 days at current usage</p>
            </CardContent>
            <CardFooter><Button variant="outline" className="w-full">Buy credits <ExternalLink /></Button></CardFooter>
          </Card>
        </div>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div className="space-y-1.5"><CardTitle>Payment method</CardTitle><CardDescription>Visa ending in 4242 · expires 08/28</CardDescription></div>
            <Button variant="outline" size="sm"><CreditCard /> Update</Button>
          </CardHeader>
        </Card>
        <Card className="py-0">
          <CardHeader className="pt-4"><CardTitle>Invoices</CardTitle></CardHeader>
          <Table>
            <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Description</TableHead><TableHead>Amount</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {["Nov 12, 2026", "Oct 12, 2026", "Sep 12, 2026"].map((d) => (
                <TableRow key={d}><TableCell>{d}</TableCell><TableCell>Pro plan · monthly</TableCell><TableCell>$149.00</TableCell><TableCell><Badge variant="secondary">Paid</Badge></TableCell><TableCell className="text-right"><Button variant="link" size="sm">Download</Button></TableCell></TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </PageBody>
    </>
  )
}
