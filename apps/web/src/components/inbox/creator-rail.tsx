"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Plus, Sparkles, Users } from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { useWorkspace } from "@/components/workspace-provider"
import { PersonaDialog } from "@/components/persona-card"
import { api, roleRank } from "@/lib/api"
import { initials } from "@/lib/utils"
import { cn } from "@/lib/utils"

type RailCreator = { id: string; name: string; avatar: string; agency: string }

const firstName = (name: string) => name.split(/\s+/).find((w) => /\p{L}/u.test(w)) ?? name

// Infloww-style creator profiles. Picks the creator via ?creator=<id>; unread counts come from the inbox ("creator-unread" event).
// "column" = left column on tablets/desktop; "row" = sideways-scrolling row in the list header on phones.
export function CreatorRail({ variant = "column" }: { variant?: "column" | "row" }) {
  const { workspace } = useWorkspace()
  const active = useSearchParams().get("creator") ?? "all"
  const base = `/crm/${workspace.slug}`
  const [list, setList] = useState<RailCreator[]>([])
  const [unread, setUnread] = useState<Record<string, number>>({})
  const [persona, setPersona] = useState<{ id: string; name: string } | null>(null) // creator whose AI persona dialog is open
  const canEdit = roleRank[workspace.role] >= roleRank.management
  const dialog = <PersonaDialog slug={workspace.slug} creator={persona} canEdit={canEdit} onClose={() => setPersona(null)} />

  useEffect(() => {
    api<{ creators: { id: string; displayName: string; handle: string; avatarUrl: string; agency: string }[] }>(`/w/${workspace.slug}/creators`)
      .then((d) => setList(d.creators.map((c) => ({ id: c.id, name: c.displayName || c.handle, avatar: c.avatarUrl, agency: c.agency || "Other" }))))
      .catch(() => {})
  }, [workspace.id, workspace.slug])

  useEffect(() => {
    const onCounts = (e: Event) => setUnread((e as CustomEvent<Record<string, number>>).detail)
    window.addEventListener("creator-unread", onCounts)
    return () => window.removeEventListener("creator-unread", onCounts)
  }, [])

  const total = Object.values(unread).reduce((s, n) => s + n, 0)
  // Creators sorted by agency so each agency's creators sit together
  const items = [{ id: "all", name: "All", avatar: "", agency: "" }, ...[...list].sort((a, b) => a.agency.localeCompare(b.agency))]

  if (variant === "row") {
    return (
      <div className="-mx-3 flex items-start gap-1 overflow-x-auto px-3 pb-1 [scrollbar-width:none] md:hidden">
        {items.map((c, i) => {
          const isActive = active === c.id
          const count = c.id === "all" ? total : unread[c.id] ?? 0
          return (
            <div key={c.id} className="flex shrink-0 items-start gap-1">
              {/* Thin divider where a new agency group starts */}
              {c.agency !== items[i - 1]?.agency && c.id !== "all" && <div className="mx-0.5 mt-2.5 h-7 w-px bg-border" title={c.agency} />}
              <Link href={c.id === "all" ? `${base}/inbox` : `${base}/inbox?creator=${c.id}`} title={c.name}
                className={cn("flex w-14 flex-col items-center gap-0.5 rounded-xl py-1 transition-colors", isActive ? "bg-muted" : "hover:bg-muted/60")}>
                <div className="relative">
                  <Avatar className="size-9">
                    {c.avatar && <AvatarImage src={c.avatar} alt={c.name} className="object-cover" />}
                    <AvatarFallback className="text-[11px] font-semibold">{c.id === "all" ? <Users className="size-4" /> : initials(c.name)}</AvatarFallback>
                  </Avatar>
                  {count > 0 && (
                    <span className="absolute -right-1.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border-2 border-background bg-brand px-1 font-data text-[9px] font-semibold text-brand-foreground">{count}</span>
                  )}
                </div>
                <span className={cn("w-full truncate px-0.5 text-center text-[10px] leading-3.5", isActive ? "font-semibold" : "text-muted-foreground")}>
                  {c.id === "all" ? "All" : firstName(c.name)}
                </span>
              </Link>
            </div>
          )
        })}
        {active !== "all" && list.some((c) => c.id === active) && (
          <button type="button" onClick={() => { const c = list.find((x) => x.id === active)!; setPersona({ id: c.id, name: c.name }) }}
            className="flex w-14 shrink-0 flex-col items-center gap-0.5 py-1 text-[10px] leading-3.5 text-muted-foreground">
            <span className="flex size-9 items-center justify-center rounded-full border text-brand"><Sparkles className="size-4" /></span>Persona
          </button>
        )}
        <Link href={`${base}/connections`} title="Add creator" className="flex w-14 shrink-0 flex-col items-center gap-0.5 py-1 text-[10px] leading-3.5 text-muted-foreground">
          <span className="flex size-9 items-center justify-center rounded-full border border-dashed"><Plus className="size-4" /></span>Add
        </Link>
        {dialog}
      </div>
    )
  }

  return (
    <div className="hidden w-[76px] shrink-0 flex-col border-r bg-background md:flex">
      <div className="flex flex-1 flex-col items-center gap-2 overflow-y-auto px-2 py-3">
        {items.map((c, i) => {
          const isActive = active === c.id
          const count = c.id === "all" ? total : unread[c.id] ?? 0
          return (
            <div key={c.id} className="flex w-full flex-col items-center gap-2">
            {/* Divider + agency name where a new agency group starts */}
            {c.agency !== items[i - 1]?.agency && c.id !== "all" && (
              <div className="mt-1 flex w-full flex-col items-center gap-1">
                <div className="h-px w-10 bg-border" />
                <span className="w-full truncate text-center text-[9px] font-semibold uppercase tracking-wide text-muted-foreground" title={c.agency}>{c.agency}</span>
              </div>
            )}
            <div className="group relative w-full">
            {c.id !== "all" && (
              <button type="button" title="AI persona" aria-label={`AI persona for ${c.name}`} onClick={() => setPersona({ id: c.id, name: c.name })}
                className={cn("absolute top-1 right-0.5 z-10 flex size-5 items-center justify-center rounded-full border bg-background text-brand shadow-sm transition-opacity", isActive ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus:opacity-100")}>
                <Sparkles className="size-3" />
              </button>
            )}
            <Link
              href={c.id === "all" ? `${base}/inbox` : `${base}/inbox?creator=${c.id}`}
              title={c.name}
              className={cn("flex w-full flex-col items-center gap-1 rounded-2xl py-2 transition-colors", isActive ? "bg-muted" : "hover:bg-muted/60")}
            >
              <div className="relative">
                <Avatar className="size-11">
                  {c.avatar && <AvatarImage src={c.avatar} alt={c.name} className="object-cover" />}
                  <AvatarFallback className="text-xs font-semibold">{c.id === "all" ? <Users className="size-5" /> : initials(c.name)}</AvatarFallback>
                </Avatar>
                {count > 0 && (
                  <span className="absolute -right-1.5 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-background bg-brand px-1 font-data text-[10px] font-semibold text-brand-foreground">{count}</span>
                )}
              </div>
              <span className={cn("w-full truncate px-1 text-center text-[11px]", isActive ? "font-semibold text-foreground" : "text-muted-foreground")}>
                {/* First word that has letters, so "🌸 Taina 🌸" shows "Taina" */}
                {c.id === "all" ? "All" : firstName(c.name)}
              </span>
            </Link>
            </div>
            </div>
          )
        })}
      </div>
      <Link href={`${base}/connections`} className="mx-auto mb-3 flex flex-col items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
        <span className="flex size-10 items-center justify-center rounded-xl border bg-background shadow-sm"><Plus className="size-5" /></span>
        Add
      </Link>
      {dialog}
    </div>
  )
}
