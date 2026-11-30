"use client"

import { useState } from "react"
import { ChevronDown, Crown } from "lucide-react"
import { cn } from "@/lib/utils"

// Raw Fanvue fan insights (GET /insights/fans). Money is in cents.
type Source = { total?: number; count?: number; average?: number | null }
export type FanInsights = {
  status?: "subscriber" | "expired" | "follower" | "not_contactable"
  spending?: {
    lastPurchaseAt?: string | null
    total?: { total?: number }
    maxSinglePayment?: { total?: number }
    sources?: Record<string, Source>
  }
  subscription?: { createdAt?: string | null; renewsAt?: string | null; autoRenewalEnabled?: boolean }
}

const usd = (cents = 0) => {
  const d = cents / 100
  return d >= 1000 ? `$${(d / 1000).toFixed(d >= 10000 ? 1 : 2).replace(/\.?0+$/, "")}k` : `$${d.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
}
const dayMs = 86400_000
function since(iso?: string | null) {
  if (!iso) return "—"
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / dayMs)
  if (d < 1) return "Today"
  return d < 30 ? `${d}d ago` : d < 365 ? `${Math.floor(d / 30)}mo ago` : `${Math.floor(d / 365)}y ago`
}
// Length of the subscription: start → end date (if it already ended) or → today.
function duration(iso?: string | null, end?: string | null) {
  if (!iso) return "—"
  const stop = end && new Date(end).getTime() < Date.now() ? new Date(end).getTime() : Date.now()
  const d = Math.max(0, Math.floor((stop - new Date(iso).getTime()) / dayMs))
  const m = Math.floor(d / 30)
  return m > 0 ? `${m} month${m > 1 ? "s" : ""} ${d % 30} days` : `${d} days`
}
const date = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—")

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <div className="rounded-xl border bg-card">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-3 py-2.5 text-sm font-semibold">
        {title}
        <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", !open && "-rotate-90")} />
      </button>
      {open && <div className="space-y-2.5 px-3 pb-3 text-sm">{children}</div>}
    </div>
  )
}

function Row({ label, value, sub, valueClass }: { label: string; value: React.ReactNode; sub?: string; valueClass?: string }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <div className="text-right">
        <div className={cn("font-data font-medium", valueClass)}>{value}</div>
        {sub && <div className="font-data text-xs text-muted-foreground">{sub}</div>}
      </div>
    </div>
  )
}

// Infloww-style "Spender insights": spending behaviour + subscription, all from Fanvue data.
export function SpenderInsights({ insights, totalSpendCents, topSpender }: { insights: FanInsights | null; totalSpendCents: number; topSpender: boolean }) {
  const sp = insights?.spending
  const src = sp?.sources ?? {}
  const ppv = src.message ?? {}
  const tip = src.tip ?? {}
  const post = src.post ?? {}
  const subs = { total: (src.subscription?.total ?? 0) + (src.renewal?.total ?? 0) }
  const sub = insights?.subscription
  const hasData = !!insights?.status

  const status = { subscriber: ["Active", "text-emerald-600"], expired: ["Expired", "text-destructive"], follower: ["Follower", "text-muted-foreground"], not_contactable: ["Not contactable", "text-muted-foreground"] }[insights?.status ?? "follower"] ?? ["—", ""]

  return (
    <div className="space-y-3">
      <Card title="Spending behavior">
        <div className="grid grid-cols-2 divide-x">
          <div className="pr-3">
            <div className="text-xs text-muted-foreground">Total spend</div>
            <div className="flex items-center gap-1 font-data text-xl font-bold">{usd(totalSpendCents)}{topSpender && <Crown className="size-4 text-amber-500" aria-label="Top spender" />}</div>
          </div>
          <div className="pl-3">
            <div className="text-xs text-muted-foreground">Last spend</div>
            <div className="font-data text-xl font-bold">{since(sp?.lastPurchaseAt)}</div>
          </div>
        </div>
        {hasData ? (
          <div className="space-y-2.5 border-t pt-2.5">
            <Row label="PPV" value={`${usd(ppv.total)} total`} sub={ppv.count ? `${usd(ppv.average ?? 0)} avg · ${ppv.count} bought` : undefined} />
            {!!post.count && <Row label="Posts" value={`${usd(post.total)} total`} sub={`${usd(post.average ?? 0)} avg · ${post.count} bought`} />}
            <Row label="Tips" value={`${usd(tip.total)} total`} sub={tip.count ? `${usd(tip.average ?? 0)} avg · ${tip.count} tips` : undefined} />
            <Row label="Subscriptions" value={`${usd(subs.total)} total`} />
            <Row label="Highest spend" value={usd(sp?.maxSinglePayment?.total)} />
          </div>
        ) : (
          <p className="border-t pt-2.5 text-xs text-muted-foreground">Breakdown appears after the next Fanvue sync.</p>
        )}
      </Card>
      {hasData && (
        <Card title="Subscription">
          <Row label="Status" value={status[0]} valueClass={status[1]} />
          <Row label="Subscribed since" value={date(sub?.createdAt)} />
          <Row label="Duration" value={duration(sub?.createdAt, sub?.renewsAt)} />
          <Row label={sub?.autoRenewalEnabled ? "Renews" : "Ends"} value={date(sub?.renewsAt)} />
          <Row label="Auto-renewal" value={sub?.autoRenewalEnabled ? "On" : "Off"} valueClass={sub?.autoRenewalEnabled ? "" : "text-amber-600"} />
        </Card>
      )}
    </div>
  )
}
