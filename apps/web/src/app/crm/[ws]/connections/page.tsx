"use client"

import { useState } from "react"
import { RefreshCw } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { PageBody, PageHeader } from "@/components/page-header"
import { connections as initialConnections, type ConnectionItem } from "@/lib/mock"
import { cn } from "@/lib/utils"

const statusStyle: Record<string, string> = {
  Connected: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  "Needs reconnect": "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  Error: "bg-red-500/10 text-red-700 dark:text-red-300",
  "Not connected": "bg-muted text-muted-foreground",
  "Coming soon": "bg-muted text-muted-foreground",
}

function SetupSheet({ item, onConnect }: { item: ConnectionItem; onConnect: (name: string) => void }) {
  const [open, setOpen] = useState(false)
  const oauth = item.method.startsWith("OAuth")
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild><Button size="sm" className="h-7 text-xs">Connect</Button></SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Connect {item.name}</SheetTitle>
          <SheetDescription>Method: {item.method}</SheetDescription>
        </SheetHeader>
        <div className="grid gap-4 px-4">
          {oauth ? (
            <p className="text-sm text-muted-foreground">
              Connect once as an <strong>Agency</strong> to auto-sync all your creators without per-model OAuth, or connect a <strong>Solo Creator</strong> account directly.
            </p>
          ) : item.method === "Webhook" ? (
            <>
              <div className="grid gap-2"><Label>Endpoint URL</Label><Input placeholder="https://your-bot.com/webhook" /></div>
              <div className="grid gap-2"><Label>Signing secret</Label><Input type="password" placeholder="whsec_…" /></div>
            </>
          ) : (
            <div className="grid gap-2"><Label>{item.method}</Label><Input type="password" placeholder="Paste key or token" /></div>
          )}
          <p className="text-xs text-muted-foreground">Secrets are encrypted at rest (AES-256-GCM) and never shown again.</p>
        </div>
        <SheetFooter>
          <Button onClick={() => { onConnect(item.name); setOpen(false) }}>
            {oauth ? `Continue to ${item.name}` : "Save connection"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

export default function ConnectionsPage() {
  const [groups, setGroups] = useState(initialConnections)
  const [autoSync, setAutoSync] = useState(true)

  function updateStatus(name: string, status: string, synced: string, account?: string) {
    setGroups((prev) =>
      prev.map((g) => ({
        ...g,
        items: g.items.map((c) => (c.name === name ? { ...c, status, synced, ...(account !== undefined ? { account } : {}) } : c)),
      })),
    )
  }

  return (
    <>
      <PageHeader title="Connections" description="Platforms, chatbots and services linked to this workspace" />
      <PageBody>
        <Card className="flex flex-row items-center justify-between gap-4 px-4 py-3">
          <div>
            <div className="text-sm font-medium">Auto-sync new agency creators</div>
            <div className="text-xs text-muted-foreground">
              When your agency adds a creator on Fanvue or OmniOFM Chatbot, add them automatically to both CRM and Chatbot.
            </div>
          </div>
          <Switch
            checked={autoSync}
            onCheckedChange={(v) => {
              setAutoSync(v)
              toast(v ? "Auto-sync enabled for new agency creators" : "Auto-sync paused")
            }}
          />
        </Card>

        {groups.map((g) => (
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
                  <div className="hidden w-44 text-xs text-muted-foreground lg:block">{c.account || "—"}{c.synced && <div>Synced {c.synced}</div>}</div>
                  <Badge variant="secondary" className={cn("w-28 justify-center border-0", statusStyle[c.status])}>{c.status}</Badge>
                  <div className="flex w-44 justify-end gap-1">
                    {c.status === "Coming soon" ? <span className="text-xs text-muted-foreground">Not available yet</span>
                      : c.status === "Not connected" ? (
                        <SetupSheet
                          item={c}
                          onConnect={(name) => {
                            updateStatus(name, "Connected", "Just now", "Connected")
                            toast(`${name} connected`)
                          }}
                        />
                      ) : (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs"
                            onClick={() => {
                              updateStatus(c.name, "Connected", "Just now")
                              toast(`${c.name} synced`)
                            }}
                          >
                            <RefreshCw /> {c.status === "Connected" ? "Sync" : "Reconnect"}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 text-xs text-destructive"
                            onClick={() => {
                              updateStatus(c.name, "Not connected", "", "")
                              toast(`${c.name} disconnected`)
                            }}
                          >
                            Disconnect
                          </Button>
                        </>
                      )}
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
