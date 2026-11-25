import Link from "next/link"
import { cn } from "@/lib/utils"

export function Logo({ className, href = "/" }: { className?: string; href?: string }) {
  return (
    <Link href={href} className={cn("font-display text-lg font-extrabold tracking-tight", className)}>
      omniofm<span className="text-brand">.</span>crm
    </Link>
  )
}
