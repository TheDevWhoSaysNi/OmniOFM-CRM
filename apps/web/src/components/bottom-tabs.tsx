"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { BarChart3, ImageIcon, Inbox, LayoutDashboard, Settings } from "lucide-react"
import { cn } from "@/lib/utils"

// Phone-only bottom tabs for the most used pages; the top-left sidebar button opens the rest.
// Hidden on md+ (desktop keeps the sidebar) and while a chat is open on a phone.
export function BottomTabs({ ws }: { ws: string }) {
  const pathname = usePathname()
  const base = `/crm/${ws}`
  const tabs = [
    { title: "Home", url: base, icon: LayoutDashboard, exact: true },
    { title: "Inbox", url: `${base}/inbox`, icon: Inbox },
    { title: "Vault", url: `${base}/vault`, icon: ImageIcon },
    { title: "Analytics", url: `${base}/analytics`, icon: BarChart3 },
    { title: "Settings", url: `${base}/settings`, icon: Settings },
  ]

  return (
    <nav className="bottom-tabs fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      <div className="grid h-14 grid-cols-5">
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
