import { ArrowDownRight, ArrowUpRight } from "lucide-react"
import { cn } from "@/lib/utils"

export type Kpi = { label: string; value: string; delta?: number; hint?: string; alert?: boolean }

// One compact bar of key numbers, separated by dividers instead of separate cards.
export function KpiStrip({ items }: { items: Kpi[] }) {
  return (
    <dl className="grid grid-cols-2 overflow-hidden rounded-lg border bg-card sm:grid-cols-3 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none">
      {items.map((k) => (
        <div key={k.label} className="border-r border-b px-4 py-3 last:border-r-0 lg:border-b-0">
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {k.alert && <span className="size-1.5 rounded-full bg-brand" />}{k.label}
          </dt>
          <dd className={cn("font-data mt-1 text-xl font-medium", k.alert && "text-brand")}>{k.value}</dd>
          <dd className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
            {k.delta !== undefined && (
              <span className={cn("flex items-center", k.delta >= 0 ? "text-money" : "text-destructive")}>
                {k.delta >= 0 ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}{Math.abs(k.delta)}%
              </span>
            )}
            {k.hint}
          </dd>
        </div>
      ))}
    </dl>
  )
}
