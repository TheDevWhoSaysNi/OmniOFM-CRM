import { RefreshCw } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { PageBody, PageHeader } from "@/components/page-header"
import { connections } from "@/lib/mock"
import { cn } from "@/lib/utils"

const statusStyle: Record<string, string> = {
  Connected: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  "Needs reconnect": "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  Error: "bg-red-500/10 text-red-700 dark:text-red-300",
  "Not connected": "bg-muted text-muted-foreground",
  "Coming soon": "bg-muted text-muted-foreground",
}

function SetupSheet({ name, method }: { name: string; method: string }) {
  const oauth = method.startsWith("OAuth")
  return (
    <Sheet>
      <SheetTrigger asChild><Button size="sm">Connect</Button></SheetTrigger>
      <SheetContent>
        <SheetHeader><SheetTitle>Connect {name}</SheetTitle><SheetDescription>Method: {method}</SheetDescription></SheetHeader>
        <div className="grid gap-4 px-4">
          {oauth ? (
            <p className="text-sm text-muted-foreground">You&apos;ll be redirected to {name} to approve access. We only request the scopes needed for chat, vault and earnings.</p>
          ) : method === "Webhook" ? (
            <>
              <div className="grid gap-2"><Label>Endpoint URL</Label><Input placeholder="https://your-bot.com/webhook" /></div>
              <div className="grid gap-2"><Label>Signing secret</Label><Input type="password" placeholder="whsec_…" /></div>
            </>
          ) : (
            <div className="grid gap-2"><Label>{method}</Label><Input type="password" placeholder="Paste key or token" /></div>
          )}
          <p className="text-xs text-muted-foreground">Secrets are encrypted at rest and never shown again.</p>
        </div>
        <SheetFooter><Button>{oauth ? `Continue to ${name}` : "Save connection"}</Button></SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

export default function ConnectionsPage() {
  return (
    <>
      <PageHeader title="Connections" />
      <PageBody>
        <p className="-mt-2 text-muted-foreground">Connect creator platforms, chatbots and Suncoast services to this workspace.</p>
        {connections.map((g) => (
          <section key={g.group} className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{g.group}</h2>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {g.items.map((c) => (
                <Card key={c.name} className="gap-4">
                  <CardHeader>
                    <div className="flex items-start justify-between">
                      <div className="flex size-10 items-center justify-center rounded-lg bg-muted font-semibold">{c.name[0]}</div>
                      <Badge variant="secondary" className={cn("border-0", statusStyle[c.status])}>{c.status}</Badge>
                    </div>
                    <CardTitle className="pt-2">{c.name}</CardTitle>
                    <CardDescription>{c.desc}</CardDescription>
                  </CardHeader>
                  <CardContent className="mt-auto space-y-1 text-xs text-muted-foreground">
                    <div>Method: <span className="text-foreground">{c.method}</span></div>
                    {c.account && <div>Account: <span className="text-foreground">{c.account}</span></div>}
                    {c.synced && <div>Last synced: <span className="text-foreground">{c.synced}</span></div>}
                  </CardContent>
                  <CardFooter className="gap-2">
                    {c.status === "Coming soon" ? <Button size="sm" variant="outline" disabled>Coming soon</Button>
                      : c.status === "Not connected" ? <SetupSheet name={c.name} method={c.method} />
                      : <>
                          <Button size="sm" variant="outline"><RefreshCw /> {c.status === "Connected" ? "Sync" : "Reconnect"}</Button>
                          <Button size="sm" variant="ghost" className="text-red-600">Disconnect</Button>
                        </>}
                  </CardFooter>
                </Card>
              ))}
            </div>
          </section>
        ))}
      </PageBody>
    </>
  )
}
