"use client"

import { useEffect, useState } from "react"

// Sample events (example data) cycling to show what the inbox feed looks like.
const events = [
  { t: "PPV unlocked", who: "mike_88 → Ava", amt: "+$25.00", money: true },
  { t: "Bot handed off", who: "jordan.k → Luna", amt: "needs human", money: false },
  { t: "Tip received", who: "danny_r → Sofia", amt: "+$50.00", money: true },
  { t: "Mia clocked in", who: "Shift 6pm–2am EST", amt: "Ava, Ivy", money: false },
  { t: "Subscription renewed", who: "theo_w → Ava", amt: "+$9.99", money: true },
  { t: "Mass DM sent", who: "Weekend drop · 1,240 fans", amt: "$15 PPV", money: false },
  { t: "PPV unlocked", who: "chris.p → Ivy", amt: "+$40.00", money: true },
]

export function LiveFeed() {
  const [start, setStart] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setStart((s) => (s + 1) % events.length), 2600)
    return () => clearInterval(id)
  }, [])
  const rows = Array.from({ length: 5 }, (_, i) => events[(start + events.length - i) % events.length])

  return (
    <div className="border border-[var(--l-ink)] bg-[var(--l-surface)]">
      <div className="flex items-center justify-between border-b border-[var(--l-ink)] px-4 py-2.5">
        <span className="font-data text-xs uppercase tracking-wider">Agency feed</span>
        <span className="flex items-center gap-2 font-data text-xs text-[var(--l-muted)]">
          <span className="size-2 rounded-full bg-[var(--l-accent)]" /> live · example data
        </span>
      </div>
      <ul>
        {rows.map((e, i) => (
          <li key={`${start}-${i}`} style={i === 0 ? { animation: "feed-in .4s ease-out" } : undefined}
            className="grid grid-cols-[1fr_auto] gap-x-4 border-b border-[var(--l-line)] px-4 py-3 last:border-0">
            <span className="text-sm font-medium">{e.t}</span>
            <span className={`font-data text-sm ${e.money ? "text-[var(--l-money)]" : "text-[var(--l-muted)]"}`}>{e.amt}</span>
            <span className="col-span-2 text-xs text-[var(--l-muted)]">{e.who}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
