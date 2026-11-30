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

const money = (c: number) => `$${(c / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`

// Management view: what chatters sent, without opening each chat.
export default function MessagesDashboardPage() {
  const { workspace } = useWorkspace()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [chatter, setChatter] = useState("all")
  const [forbidden, setForbidden] = useState(false)

  useEffect(() => {
    if (workspace.id === "demo") { setRows([]); return }
    api<{ messages: Row[] }>(`/w/${workspace.slug}/messages-dashboard`)
      .then((d) => setRows(d.messages))
      .catch((e) => (e instanceof ApiError && e.status === 403 ? setForbidden(true) : toast.error(e.message)))
  }, [workspace.id, workspace.slug])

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
        )}
      </PageBody>
    </>
  )
}
