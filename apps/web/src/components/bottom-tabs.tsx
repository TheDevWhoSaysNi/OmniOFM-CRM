"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import type { ElementType } from "react"
import { BarChart3, CalendarClock, ImageIcon, Inbox, LayoutDashboard, Settings } from "lucide-react"
import { cn } from "@/lib/utils"
import { roleRank } from "@/lib/api"
import { useWorkspace } from "@/components/workspace-provider"

// Phone-only bottom tabs for the most used pages (chatters only get Inbox and Schedule, like the sidebar); the top-left sidebar button opens the rest.
// Hidden on md+ (desktop keeps the sidebar) and while a chat is open on a phone.
export function BottomTabs({ ws }: { ws: string }) {
  const pathname = usePathname()
  const { workspace } = useWorkspace()
  const rank = roleRank[workspace.role] ?? 0
  const base = `/crm/${ws}`
  const allTabs: { title: string; url: string; icon: ElementType; exact?: boolean; min?: "management" }[] = [
    { title: "Home", url: base, icon: LayoutDashboard, exact: true, min: "management" },
    { title: "Inbox", url: `${base}/inbox`, icon: Inbox },
    { title: "Schedule", url: `${base}/schedule`, icon: CalendarClock },
    { title: "Vault", url: `${base}/vault`, icon: ImageIcon, min: "management" },
    { title: "Analytics", url: `${base}/analytics`, icon: BarChart3, min: "management" },
    { title: "Settings", url: `${base}/settings`, icon: Settings, min: "management" },
  ]
  const tabs = allTabs.filter((t) => !t.min || rank >= roleRank[t.min])

  return (
    <nav className="bottom-tabs fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      <div className="grid h-14" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
        {tabs.map((t) => {
          const active = t.exact ? pathname === t.url : pathname.startsWith(t.url)
          return (
            <Link key={t.title} href={t.url} className={cn("flex flex-col items-center justify-center gap-0.5 text-[11px]", active ? "font-medium text-foreground" : "text-muted-foreground")}>
              <t.icon className="size-5" />
              {t.title}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
