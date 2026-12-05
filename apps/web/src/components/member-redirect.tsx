"use client"

import { useEffect, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { useWorkspace } from "@/components/workspace-provider"
import { roleRank } from "@/lib/api"

// Chatters (members) only use the inbox: send them there instead of a page they can't use.
export function MemberRedirect({ ws, children }: { ws: string; children: ReactNode }) {
  const router = useRouter()
  const { workspace } = useWorkspace()
  const blocked = (roleRank[workspace.role] ?? 0) < roleRank.management
  useEffect(() => { if (blocked) router.replace(`/crm/${ws}/inbox`) }, [blocked, router, ws])
  return blocked ? null : <>{children}</>
}
