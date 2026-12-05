"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Image as ImageIcon, Inbox, Loader2, Sparkles } from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { PageBody, PageHeader } from "@/components/page-header"
import { PersonaDialog } from "@/components/persona-card"
import { MemberRedirect } from "@/components/member-redirect"
import { useWorkspace } from "@/components/workspace-provider"
import { api, roleRank } from "@/lib/api"
import { initials } from "@/lib/utils"

type Creator = { id: string; handle: string; displayName: string; avatarUrl: string; platform: string; active: boolean; assignedUserIds: string[]; agency: string }
type Stat = { fans: number; unread: number; earn7Cents: number; earn30Cents: number; hasPersona: boolean }
type Member = { userId: string; name: string; email: string }

const money = (c: number) => `$${(c / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}`

// One row per creator: who she is, who chats for her, quick numbers, and her AI persona.
export default function CreatorsPage() {
  const { workspace } = useWorkspace()
  return <MemberRedirect ws={workspace.slug}><CreatorsInner /></MemberRedirect>
}

function CreatorsInner() {
  const { workspace } = useWorkspace()
  const base = `/crm/${workspace.slug}`
  const canEdit = roleRank[workspace.role] >= roleRank.management
  const [creators, setCreators] = useState<Creator[] | null>(null)
  const [stats, setStats] = useState<Record<string, Stat>>({})
  const [members, setMembers] = useState<Record<string, string>>({})
  const [persona, setPersona] = useState<{ id: string; name: string } | null>(null)

  const loadStats = () => api<{ stats: Record<string, Stat> }>(`/w/${workspace.slug}/creators/stats`).then((d) => setStats(d.stats)).catch(() => {})
  useEffect(() => {
    api<{ creators: Creator[] }>(`/w/${workspace.slug}/creators`).then((d) => setCreators(d.creators)).catch(() => setCreators([]))
    void loadStats()
    api<{ members: Member[] }>(`/w/${workspace.slug}/members`)
      .then((d) => setMembers(Object.fromEntries(d.members.map((m) => [m.userId, m.name || m.email]))))
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace.slug])

  return (
    <>
      <PageHeader title="Creators" description="Profiles, chatters, numbers and AI persona" />
      <PageBody>
        {creators === null ? (
          <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />
        ) : creators.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            No creators yet. <Link href={`${base}/connections`} className="text-brand hover:underline">Connect Fanvue</Link> to sync them.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Creator</th>
                  <th className="px-3 py-2 text-right font-medium">Fans</th>
                  <th className="px-3 py-2 text-right font-medium">Unread</th>
                  <th className="px-3 py-2 text-right font-medium">7 days</th>
                  <th className="px-3 py-2 text-right font-medium">30 days</th>
                  <th className="hidden px-3 py-2 font-medium md:table-cell">Chatters</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {creators.map((c) => {
                  const st = stats[c.id]
                  const name = c.displayName || c.handle
                  const chatters = c.assignedUserIds.map((id) => members[id]).filter(Boolean)
                  return (
                    <tr key={c.id} className="border-t hover:bg-muted/30">
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <Avatar className="size-8">
                            {c.avatarUrl && <AvatarImage src={c.avatarUrl} alt={name} className="object-cover" />}
                            <AvatarFallback className="text-[10px]">{initials(name)}</AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 truncate font-medium">{name}{!c.active && <Badge variant="outline" className="text-[10px]">Paused</Badge>}</div>
                            <div className="truncate text-xs text-muted-foreground">@{c.handle}{c.agency ? ` · ${c.agency}` : ""}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-data">{st ? st.fans : "–"}</td>
                      <td className="px-3 py-2 text-right font-data">{st ? st.unread : "–"}</td>
                      <td className="px-3 py-2 text-right font-data">{st ? money(st.earn7Cents) : "–"}</td>
                      <td className="px-3 py-2 text-right font-data">{st ? money(st.earn30Cents) : "–"}</td>
                      <td className="hidden max-w-48 truncate px-3 py-2 text-xs md:table-cell">
                        {chatters.length ? chatters.join(", ") : <Link href={`${base}/team`} className="text-muted-foreground hover:text-brand">Assign</Link>}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex justify-end gap-0.5">
                          <Button size="icon" variant="ghost" className="size-8" title="Inbox" asChild><Link href={`${base}/inbox?creator=${c.id}`}><Inbox /></Link></Button>
                          <Button size="icon" variant="ghost" className="size-8" title="Vault" asChild><Link href={`${base}/vault`}><ImageIcon /></Link></Button>
                          <Button size="icon" variant="ghost" className={st?.hasPersona ? "size-8 text-brand" : "size-8"} title={st?.hasPersona ? "AI persona" : "Set AI persona"}
                            onClick={() => setPersona({ id: c.id, name })}><Sparkles /></Button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </PageBody>
      <PersonaDialog slug={workspace.slug} creator={persona} canEdit={canEdit} onClose={() => { setPersona(null); void loadStats() }} />
    </>
  )
}
