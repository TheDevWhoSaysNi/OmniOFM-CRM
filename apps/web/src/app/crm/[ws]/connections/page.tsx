import { RefreshCw } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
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
      <SheetTrigger asChild><Button size="sm" className="h-7 text-xs">Connect</Button></SheetTrigger>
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
      <PageHeader title="Connections" description="Platforms, chatbots and services linked to this workspace" />
      <PageBody>
        {connections.map((g) => (
          <Card key={g.group} className="gap-0 py-0">
            <div className="border-b bg-muted/40 px-4 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">{g.group}</div>
            <ul className="divide-y">
              {g.items.map((c) => (
                <li key={c.name} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-background font-display text-sm font-bold">{c.name[0]}</div>
                  <div className="min-w-0 flex-1 basis-48">
                    <div className="text-sm font-medium">{c.name}</div>
                    <div className="truncate text-xs text-muted-foreground">{c.desc}</div>
                  </div>
                  <div className="hidden w-32 text-xs text-muted-foreground md:block">{c.method}</div>
                  <div className="hidden w-40 text-xs text-muted-foreground lg:block">{c.account || "—"}{c.synced && <div>Synced {c.synced}</div>}</div>
                  <Badge variant="secondary" className={cn("w-28 justify-center border-0", statusStyle[c.status])}>{c.status}</Badge>
                  <div className="flex w-44 justify-end gap-1">
                    {c.status === "Coming soon" ? <span className="text-xs text-muted-foreground">Not available yet</span>
                      : c.status === "Not connected" ? <SetupSheet name={c.name} method={c.method} />
                      : <>
                          <Button size="sm" variant="outline" className="h-7 text-xs"><RefreshCw /> {c.status === "Connected" ? "Sync" : "Reconnect"}</Button>
                          <Button size="sm" variant="ghost" className="h-7 text-xs text-destructive">Disconnect</Button>
                        </>}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </PageBody>
    </>
  )
}
