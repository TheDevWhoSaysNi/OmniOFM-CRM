"use client"

import Link from "next/link"
import { Bot } from "lucide-react"
import { useWorkspace } from "@/components/workspace-provider"
import { useChatbotCredits } from "@/hooks/use-credits"

export function CreditsPill() {
  const { workspace } = useWorkspace()
  const credits = useChatbotCredits()

  if (credits === null) return null

  const low = credits < 500
  return (
    <Link
      href={`/crm/${workspace.slug}/billing`}
      title={low ? "Chatbot credits running low · click to top up" : "Chatbot credits · click to manage"}
      className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors hover:bg-accent ${
        low ? "border-destructive/40 text-destructive" : "text-foreground"
      }`}
    >
      <Bot className="size-3.5 text-muted-foreground" />
      <span className="font-data font-semibold">{credits.toLocaleString()}</span>
      <span className="hidden text-muted-foreground sm:inline">credits</span>
    </Link>
  )
}
