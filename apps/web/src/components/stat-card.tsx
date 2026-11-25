import { ArrowDownRight, ArrowUpRight, type LucideIcon } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"

export function StatCard({ title, value, delta, icon: Icon, hint }: { title: string; value: string; delta?: number; icon: LucideIcon; hint?: string }) {
  return (
    <Card className="gap-2">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <Icon className="size-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="font-data text-2xl font-medium tracking-tight">{value}</div>
        <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
          {delta !== undefined && (
            <span className={cn("flex items-center font-medium", delta >= 0 ? "text-money" : "text-red-600")}>
              {delta >= 0 ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}{Math.abs(delta)}%
            </span>
          )}
          {hint}
        </p>
      </CardContent>
    </Card>
  )
}
