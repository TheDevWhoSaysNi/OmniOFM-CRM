"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"

const tabs = [
  { href: "/admin/ai", label: "AI usage" },
  { href: "/admin/audit", label: "Audit log" },
]

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  return (
    <div className="mx-auto min-h-svh max-w-6xl">
      <nav className="flex items-center gap-1 border-b bg-muted/30 px-3 py-1.5 text-xs">
        {tabs.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            className={cn(
              "rounded-md px-2 py-1 font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
              pathname.startsWith(t.href) && "bg-background text-foreground shadow-xs"
            )}
          >
            {t.label}
          </Link>
        ))}
        <span className="ml-auto text-[11px] text-muted-foreground">Platform super admin</span>
      </nav>
      {children}
    </div>
  )
}
