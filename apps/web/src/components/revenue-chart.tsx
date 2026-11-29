"use client"

import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis } from "recharts"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { revenueSeries } from "@/lib/mock"

const config = {
  subs: { label: "Subscriptions", color: "var(--chart-2)" },
  tips: { label: "Tips", color: "var(--chart-4)" },
  ppv: { label: "PPV", color: "var(--chart-1)" },
} satisfies ChartConfig

const tipsConfig = { tips: { label: "Tips", color: "var(--chart-4)" } } satisfies ChartConfig

// With `tips` (real data: dollars per day) it shows tips only; without, the demo series.
export function RevenueChart({ type = "area", tips }: { type?: "area" | "bar"; tips?: { day: string; tips: number }[] }) {
  if (tips)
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
  return (
    <ChartContainer config={config} className="h-[220px] w-full">
      {type === "area" ? (
        <AreaChart data={revenueSeries} margin={{ left: 0, right: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} minTickGap={28} />
          <ChartTooltip content={<ChartTooltipContent indicator="dot" />} />
          {(["subs", "tips", "ppv"] as const).map((k) => (
            <Area key={k} dataKey={k} type="monotone" stackId="a" fill={`var(--color-${k})`} fillOpacity={0.35} stroke={`var(--color-${k})`} />
          ))}
          <ChartLegend content={<ChartLegendContent />} />
        </AreaChart>
      ) : (
        <BarChart data={revenueSeries}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} minTickGap={28} />
          <ChartTooltip content={<ChartTooltipContent />} />
          <Bar dataKey="subs" stackId="a" fill="var(--color-subs)" />
          <Bar dataKey="tips" stackId="a" fill="var(--color-tips)" />
          <Bar dataKey="ppv" stackId="a" fill="var(--color-ppv)" radius={[4, 4, 0, 0]} />
          <ChartLegend content={<ChartLegendContent />} />
        </BarChart>
      )}
    </ChartContainer>
  )
}
