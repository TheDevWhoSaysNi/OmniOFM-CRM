import Link from "next/link"
import { cn } from "@/lib/utils"

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("size-7 shrink-0", className)} aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#121413" />
      <circle cx="28" cy="31" r="13" fill="none" stroke="#fff" strokeWidth="7" />
      <circle cx="47" cy="45" r="5.5" fill="#e0407b" />
    </svg>
  )
}

export function Logo({ className, href = "/", mark = true }: { className?: string; href?: string; mark?: boolean }) {
  return (
    <Link href={href} className={cn("flex items-center gap-2 font-display text-lg font-extrabold tracking-tight", className)}>
      {mark && <LogoMark />}
      <span>omniofm<span className="text-brand">.</span>crm</span>
    </Link>
  )
}
