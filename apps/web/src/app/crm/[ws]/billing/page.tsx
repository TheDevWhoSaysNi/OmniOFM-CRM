"use client"

import { useEffect, useState } from "react"
import { Bot, Loader2 } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageBody, PageHeader } from "@/components/page-header"
import { useWorkspace } from "@/components/workspace-provider"
import { api, roleRank } from "@/lib/api"
import { workspace as mockWs } from "@/lib/mock"

type Billing = {
  configured: boolean
  error?: string
  accountId?: string
  balanceCredits?: number
  perCreator?: { creatorId: string; name: string; credits7d: number; credits30d: number }[]
  used7d?: number
  daysLeft?: number
  ledger?: { amount: number; reason: string; created_at: string }[]
}

export default function BillingPage() {
  const { workspace } = useWorkspace()
  const demo = workspace.id === "demo"
  const isAdmin = roleRank[workspace.role] >= roleRank.admin
  const [data, setData] = useState<Billing | null>(
    demo ? { configured: true, balanceCredits: mockWs.chatbotCredits, used7d: 9700, daysLeft: 9, ledger: [] } : null,
  )
  const [error, setError] = useState("")
  const [packs, setPacks] = useState<{ enabled: boolean; packs: { id: string; credits: number; priceCents: number }[] } | null>(null)
  const [buying, setBuying] = useState("")
  const [invoice, setInvoice] = useState<{ wallet: string; amount: string | number; crypto: string; usd: number } | null>(null)

  useEffect(() => {
    if (demo || !isAdmin) return
    api<NonNullable<typeof packs>>(`/w/${workspace.slug}/billing/packs`).then(setPacks).catch(() => {})
  }, [demo, isAdmin, workspace.slug])

  // After an invoice is shown, check every 5s so the balance updates by itself once the payment is confirmed.
  useEffect(() => {
    if (!invoice) return
    const t = setInterval(() => {
      api<Billing>(`/w/${workspace.slug}/billing`).then((d) => {
        setData((prev) => {
          if (prev?.balanceCredits !== undefined && d.balanceCredits !== undefined && d.balanceCredits > prev.balanceCredits) setInvoice(null)
          return d
        })
        window.dispatchEvent(new Event("credits-changed"))
      }).catch(() => {})
    }, 5000)
    return () => clearInterval(t)
  }, [invoice, workspace.slug])

  async function buy(packId: string) {
    setBuying(packId)
    try {
      setInvoice(await api<NonNullable<typeof invoice>>(`/w/${workspace.slug}/billing/checkout`, { method: "POST", body: { packId } }))
    } catch (e) {
      setError((e as Error).message)
    }
    setBuying("")
  }

  useEffect(() => {
    if (demo || !isAdmin) return
    api<Billing>(`/w/${workspace.slug}/billing`).then(setData).catch((e) => setError(e.message))
  }, [demo, isAdmin, workspace.slug])

  let credits: React.ReactNode
  if (!isAdmin) credits = <p className="text-sm text-muted-foreground">Only admins can see billing.</p>
  else if (error) credits = <p className="text-sm text-destructive">{error}</p>
  else if (!data) credits = <Loader2 className="size-5 animate-spin text-muted-foreground" />
  else if (!data.configured) credits = <p className="text-sm text-muted-foreground">The credits service is not configured on this server.</p>
  else if (data.error) credits = <p className="text-sm text-destructive">{data.error}</p>
  else
    credits = (
      <div className="grid gap-4 sm:grid-cols-3">
        <div><div className="text-sm text-muted-foreground">Balance</div><div className="font-data text-3xl font-bold">{(data.balanceCredits ?? 0).toLocaleString()}</div></div>
        <div><div className="text-sm text-muted-foreground">Used last 7 days</div><div className="font-data text-3xl font-bold">{(data.used7d ?? 0).toLocaleString()}</div></div>
        <div>
          <div className="text-sm text-muted-foreground">Estimated days left</div>
          <div className="font-data text-3xl font-bold">{data.daysLeft !== undefined && data.daysLeft >= 0 ? Math.floor(data.daysLeft) : "—"}</div>
        </div>
        <p className="text-sm text-muted-foreground sm:col-span-3">The agency is responsible for keeping credits funded. The CRM never spends credits itself.</p>
      </div>
    )

  return (
    <>
      <PageHeader title="Billing" description="Chatbot credits and CRM plan" />
      <PageBody>
        {isAdmin && data?.configured && !data.error && (
          <Card className="py-0">
            <CardHeader className="pt-4"><CardTitle>Usage per creator</CardTitle><CardDescription>Bot replies × credits per message, from the shared pool</CardDescription></CardHeader>
            <Table>
              <TableHeader><TableRow><TableHead>Creator</TableHead><TableHead className="text-right">Last 7 days</TableHead><TableHead className="text-right">Last 30 days</TableHead></TableRow></TableHeader>
              <TableBody>
                {(data.perCreator ?? []).length === 0 && (
                  <TableRow><TableCell colSpan={3} className="py-6 text-center text-sm text-muted-foreground">No bot replies in the last 30 days</TableCell></TableRow>
                )}
                {(data.perCreator ?? []).map((c) => (
                  <TableRow key={c.creatorId}>
                    <TableCell className="text-sm">{c.name}</TableCell>
                    <TableCell className="text-right font-data">{c.credits7d.toLocaleString()}</TableCell>
                    <TableCell className="text-right font-data">{c.credits30d.toLocaleString()}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Bot className="size-4" /> Chatbot credits</CardTitle>
            <CardDescription>Agency-managed balance for OmniOFM Chatbot{data?.accountId && <> · account {data.accountId}</>}</CardDescription>
          </CardHeader>
          <CardContent>{credits}</CardContent>
        </Card>

        {isAdmin && data?.configured && !data.error && (
          <Card className="py-0">
            <CardHeader className="pt-4"><CardTitle>Credit history</CardTitle></CardHeader>
            <Table>
              <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Reason</TableHead><TableHead className="text-right">Credits</TableHead></TableRow></TableHeader>
              <TableBody>
                {(data.ledger ?? []).length === 0 && (
                  <TableRow><TableCell colSpan={3} className="py-6 text-center text-sm text-muted-foreground">No credit activity yet</TableCell></TableRow>
                )}
                {(data.ledger ?? []).map((e, i) => (
                  <TableRow key={i}>
                    <TableCell className="text-sm">{new Date(e.created_at).toLocaleString()}</TableCell>
                    <TableCell className="text-sm">{e.reason}</TableCell>
                    <TableCell className={`text-right font-data ${e.amount < 0 ? "text-muted-foreground" : "text-emerald-600"}`}>
                      {e.amount > 0 ? "+" : ""}{e.amount.toLocaleString()}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}

        {isAdmin && packs && (
          <Card>
            <CardHeader>
              <CardTitle>Buy credits</CardTitle>
              <CardDescription>{packs.enabled ? "Pay with crypto. Credits are added when the payment is confirmed on the network." : "Payments are not set up yet."}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-3">
              {packs.packs.map((p) => (
                <button key={p.id} disabled={!packs.enabled || !!buying} onClick={() => buy(p.id)}
                  className="rounded-lg border p-4 text-left hover:bg-muted disabled:opacity-50">
                  <div className="font-data text-xl font-bold">{p.credits.toLocaleString()} credits</div>
                  <div className="text-sm text-muted-foreground">${(p.priceCents / 100).toFixed(2)}{buying === p.id && " · opening…"}</div>
                </button>
              ))}
              {invoice && (
                <div className="rounded-lg border p-4 text-sm sm:col-span-3">
                  <div>Send <span className="font-data font-bold">{invoice.amount} {invoice.crypto}</span> (≈ ${invoice.usd.toFixed(2)}) to:</div>
                  <div className="mt-1 break-all font-data">{invoice.wallet}</div>
                  <div className="mt-2 text-muted-foreground">Send the exact amount. Credits appear here after the payment is confirmed.</div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>CRM plan billing</CardTitle>
            <CardDescription>Not set up yet. Subscription payments for the CRM will appear here.</CardDescription>
          </CardHeader>
        </Card>
      </PageBody>
    </>
  )
}
