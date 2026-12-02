"use client"

import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis } from "recharts"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"

const tipsConfig = { tips: { label: "Tips", color: "var(--chart-4)" } } satisfies ChartConfig

// Tips per day (dollars).
export function RevenueChart({ tips }: { tips: { day: string; tips: number }[] }) {
  return (
      <ChartContainer config={tipsConfig} className="h-[220px] w-full">
        <AreaChart data={tips} margin={{ left: 0, right: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} minTickGap={28} />
          <ChartTooltip content={<ChartTooltipContent indicator="dot" />} />
          <Area dataKey="tips" type="monotone" fill="var(--color-tips)" fillOpacity={0.35} stroke="var(--color-tips)" />
        </AreaChart>
      </ChartContainer>
    )
}
