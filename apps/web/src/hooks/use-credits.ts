"use client"

import { useEffect, useState } from "react"
import { api, roleRank } from "@/lib/api"
import { useWorkspace } from "@/components/workspace-provider"

// Chatbot credit balance (admins only). Refreshes every 20s and when billing changes.
export function useChatbotCredits() {
  const { workspace } = useWorkspace()
  const [credits, setCredits] = useState<number | null>(null)

  useEffect(() => {
    if (workspace.id === "demo" || roleRank[workspace.role] < roleRank.admin) {
      setCredits(null)
      return
    }
    const load = () =>
      api<{ configured: boolean; balanceCredits?: number }>(`/w/${workspace.slug}/billing`)
        .then((d) => setCredits(d.configured && d.balanceCredits !== undefined ? d.balanceCredits : null))
        .catch(() => {})
    load()
    const t = setInterval(load, 20000)
    window.addEventListener("credits-changed", load)
    return () => {
      clearInterval(t)
      window.removeEventListener("credits-changed", load)
    }
  }, [workspace.id, workspace.slug, workspace.role])

  return credits
}
