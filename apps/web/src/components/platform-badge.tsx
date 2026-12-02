import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

export type Platform = "fanvue" | "stacked" | "onlyfans" | "telegram"

const styles: Record<Platform, string> = {
  fanvue: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  stacked: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  onlyfans: "bg-blue-500/10 text-blue-700 dark:text-blue-300",
  telegram: "bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
}

export function PlatformBadge({ platform, className }: { platform: Platform; className?: string }) {
  return <Badge variant="secondary" className={cn("capitalize border-0", styles[platform], className)}>{platform}</Badge>
}
