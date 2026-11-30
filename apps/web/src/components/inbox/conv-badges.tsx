"use client"

import { RefreshCw, RefreshCwOff, Sparkles, Tag, X } from "lucide-react"
import type { FanInsights } from "@/components/inbox/spender-insights"
import { cn } from "@/lib/utils"

// Infloww-style badges for a chat row, built from the Fanvue insights we already sync.

const compact = (cents: number) => {
  const d = cents / 100
  if (d >= 1000) return `$${(d / 1000).toFixed(d >= 100000 ? 0 : 2).replace(/\.?0+$/, "")}K`
  return `$${d >= 100 ? Math.round(d) : d.toFixed(d % 1 ? 2 : 0)}`
}
function shortAgo(iso?: string | null) {
  if (!iso) return ""
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  if (s < 86400 * 365) return `${Math.floor(s / 86400)}d`
  return `${Math.floor(s / (86400 * 365))}y`
}

// Ring with the fan's total spend inside; the ring fills relative to the biggest spender in the list.
export function SpendRing({ cents, maxCents, online, insights }: { cents: number; maxCents: number; online?: boolean; insights?: FanInsights | null }) {
  const r = 22, len = 2 * Math.PI * r
  const fill = maxCents > 0 ? Math.max(cents > 0 ? 0.12 : 0, Math.min(1, cents / maxCents)) : 0
  const sub = insights?.subscription
  const status = insights?.status
  return (
    <div className="flex flex-col items-center gap-0.5">
      <div className="relative size-[52px]">
        <svg viewBox="0 0 52 52" className="size-full -rotate-90">
          <circle cx="26" cy="26" r={r} fill="none" strokeWidth="4.5" className="stroke-muted-foreground/25" />
          {fill > 0 && <circle cx="26" cy="26" r={r} fill="none" strokeWidth="4.5" strokeLinecap="round" className={cents >= 100000 ? "stroke-emerald-600" : "stroke-foreground/80"}
            strokeDasharray={`${fill * len} ${len}`} />}
        </svg>
        <span className="absolute inset-0 flex items-center justify-center font-data text-[11px] font-semibold">{compact(cents)}</span>
        {online && <span className="absolute right-0.5 top-0.5 size-2.5 rounded-full border-2 border-background bg-emerald-500" title="Online now" />}
      </div>
      {status === "subscriber" && (sub?.autoRenewalEnabled
        ? <RefreshCw className="size-3 text-emerald-600" aria-label="Auto-renew on" />
        : <RefreshCwOff className="size-3 text-sky-600" aria-label="Auto-renew off" />)}
      {status === "expired" && <X className="size-3 text-muted-foreground" aria-label="Subscription expired" />}
    </div>
  )
}

// Purple "✦ 10d" = subscribed for; green "3h 🏷" = time since last purchase (solid if within a day).
export function SubscribedPill({ insights }: { insights?: FanInsights | null }) {
  const since = insights?.status === "subscriber" ? insights.subscription?.createdAt : null
  if (!since) return null
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-violet-500/10 px-1 font-data text-[10px] leading-4 text-violet-600" title="Subscribed for">
      <Sparkles className="size-2.5" />{shortAgo(since)}
    </span>
  )
}

export function LastSpendPill({ insights }: { insights?: FanInsights | null }) {
  const at = insights?.spending?.lastPurchaseAt
  if (!at) return null
  const recent = Date.now() - new Date(at).getTime() < 86400_000
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-0.5 rounded-md px-1 font-data text-[10px] leading-4", recent ? "bg-emerald-600 text-white" : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400")}
      title="Last purchase">
      {shortAgo(at)}<Tag className="size-2.5" />
    </span>
  )
}
