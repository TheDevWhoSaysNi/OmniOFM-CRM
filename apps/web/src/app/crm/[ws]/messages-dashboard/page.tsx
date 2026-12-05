"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageBody, PageHeader } from "@/components/page-header"
import { useWorkspace } from "@/components/workspace-provider"
import { api, ApiError } from "@/lib/api"

type Row = { id: string; conversationId: string; chatter: string; creator: string; fan: string; text: string; priceCents: number; tipCents: number; createdAt: string }

type Missed = { conversationId: string; chatter: string; creator: string; fan: string; priceCents: number; sentAt: string }
type NewSub = { conversationId: string; creator: string; fan: string; joinedAt: string; seen: boolean; fanReplied: boolean; followedUp: boolean; followedBy: string }

const money = (c: number) => `$${(c / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`

// Management view: what chatters sent, without opening each chat.
export default function MessagesDashboardPage() {
  const { workspace } = useWorkspace()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [chatter, setChatter] = useState("all")
  const [forbidden, setForbidden] = useState(false)
  const [qc, setQc] = useState<{ missedPpv: Missed[]; newSubs: NewSub[] } | null>(null)

  useEffect(() => {
    api<{ messages: Row[] }>(`/w/${workspace.slug}/messages-dashboard`)
      .then((d) => setRows(d.messages))
      .catch((e) => (e instanceof ApiError && e.status === 403 ? setForbidden(true) : toast.error(e.message)))
    const load = () => api<{ missedPpv: Missed[]; newSubs: NewSub[] }>(`/w/${workspace.slug}/messages-dashboard/qc`).then(setQc).catch(() => {})
    load()
    const t = setInterval(load, 30000)
    return () => clearInterval(t)
  }, [workspace.id, workspace.slug])

  const missedByChatter = Object.entries((qc?.missedPpv ?? []).reduce<Record<string, number>>((a, x) => ({ ...a, [x.chatter]: (a[x.chatter] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1])
  const when = (t: string) => new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

  const names = Array.from(new Set((rows ?? []).map((r) => r.chatter))).sort()
  const shown = (rows ?? []).filter((r) => chatter === "all" || r.chatter === chatter)

  return (
    <>
      <PageHeader title="Message dashboard" description="Latest messages sent by your team">
        <Select value={chatter} onValueChange={setChatter}>
          <SelectTrigger size="sm" className="h-8 w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All chatters</SelectItem>
            {names.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}
          </SelectContent>
        </Select>
      </PageHeader>
      <PageBody>
        {forbidden ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">This page is for managers and admins only.</p>
        ) : !rows ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="space-y-4">
          {qc && (
            <>
              <Card className="py-0">
                <CardHeader className="pt-4">
                  <CardTitle>PPV with no follow-up in 2 minutes ({qc.missedPpv.length})</CardTitle>
                  <CardDescription>Last 7 days. {missedByChatter.length ? missedByChatter.map(([n, c]) => `${n}: ${c}`).join(" · ") : "No missed follow-ups."}</CardDescription>
                </CardHeader>
                {qc.missedPpv.length > 0 && (
                  <Table>
                    <TableHeader><TableRow><TableHead>Sent</TableHead><TableHead>Chatter</TableHead><TableHead>Creator</TableHead><TableHead>Fan</TableHead><TableHead>PPV</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {qc.missedPpv.map((x, i) => (
                        <TableRow key={i}>
                          <TableCell className="whitespace-nowrap text-muted-foreground">{when(x.sentAt)}</TableCell>
                          <TableCell className="font-medium">{x.chatter}</TableCell>
                          <TableCell>{x.creator}</TableCell>
                          <TableCell><Link href={`/crm/${workspace.slug}/inbox?c=${x.conversationId}`} className="hover:underline">{x.fan}</Link></TableCell>
                          <TableCell>{money(x.priceCents)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Card>
              <Card className="py-0">
                <CardHeader className="pt-4">
                  <CardTitle>New subscribers, last 48h ({qc.newSubs.length})</CardTitle>
                  <CardDescription>Whether a human has written to them yet</CardDescription>
                </CardHeader>
                {qc.newSubs.length > 0 && (
                  <Table>
                    <TableHeader><TableRow><TableHead>Joined</TableHead><TableHead>Creator</TableHead><TableHead>Fan</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {qc.newSubs.map((x, i) => (
                        <TableRow key={i}>
                          <TableCell className="whitespace-nowrap text-muted-foreground">{when(x.joinedAt)}</TableCell>
                          <TableCell>{x.creator}</TableCell>
                          <TableCell><Link href={`/crm/${workspace.slug}/inbox?c=${x.conversationId}`} className="hover:underline">{x.fan}</Link></TableCell>
                          <TableCell className="space-x-1">
                            {x.followedUp ? <Badge variant="outline">Followed up{x.followedBy ? ` by ${x.followedBy}` : ""}</Badge> : <Badge variant="destructive">No follow-up</Badge>}
                            {x.seen && !x.fanReplied && <Badge variant="outline">Viewed welcome message, no reply</Badge>}
                            {x.fanReplied && <Badge variant="outline">Replied</Badge>}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Card>
            </>
          )}
          <Card className="py-0">
            <CardHeader className="pt-4"><CardTitle>Recent messages</CardTitle><CardDescription>Last 100 messages from chatters, creators and the bot</CardDescription></CardHeader>
            <Table>
              <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Sent by</TableHead><TableHead>Creator</TableHead><TableHead>Fan</TableHead><TableHead>Message</TableHead></TableRow></TableHeader>
              <TableBody>
                {shown.length === 0 && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">No messages yet.</TableCell></TableRow>}
                {shown.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{new Date(r.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</TableCell>
                    <TableCell className="font-medium">{r.chatter}</TableCell>
                    <TableCell>{r.creator}</TableCell>
                    <TableCell>{r.fan}</TableCell>
                    <TableCell className="max-w-md truncate">
                      <Link href={`/crm/${workspace.slug}/inbox?c=${r.conversationId}`} className="hover:underline">{r.text || "(media)"}</Link>
                      {r.priceCents > 0 && <Badge variant="outline" className="ml-2">PPV {money(r.priceCents)}</Badge>}
                      {r.tipCents > 0 && <Badge variant="outline" className="ml-2">Tip {money(r.tipCents)}</Badge>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          </div>
        )}
      </PageBody>
    </>
  )
}
