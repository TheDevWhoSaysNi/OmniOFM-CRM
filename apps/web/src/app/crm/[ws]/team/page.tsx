"use client"

import { useCallback, useEffect, useState } from "react"
import { Check, Copy, Loader2, MoreHorizontal, UserPlus } from "lucide-react"
import { toast } from "sonner"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageBody, PageHeader } from "@/components/page-header"
import { MemberRedirect } from "@/components/member-redirect"
import { useWorkspace } from "@/components/workspace-provider"
import { api, roleLabel, roleRank } from "@/lib/api"
import { initials } from "@/lib/utils"
import { clearInboxCache } from "@/lib/inbox-cache"

type Member = { userId: string; email: string; name: string; photoUrl: string; role: string; joinedAt: string }
type Creator = { id: string; handle: string; displayName: string; active: boolean; assignedUserIds: string[] }
type Invite = { id: string; email: string; role: string; invitedBy: string; expiresAt: string; createdAt: string }

const roleHelp: Record<string, string> = {
  admin: "Manage team, connections, settings and billing",
  management: "Manage members, inbox, vault and campaigns",
  member: "Chat only with assigned creators",
}

const assignable = (myRole: string) => ["admin", "management", "member"].filter((r) => roleRank[myRole] > roleRank[r])

const shortDate = (s: string) => new Date(s).toLocaleDateString(undefined, { month: "short", day: "numeric" })

function CopyLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex gap-2">
      <Input readOnly value={link} onFocus={(e) => e.target.select()} className="font-mono text-xs" />
      <Button
        size="icon"
        variant="outline"
        onClick={() => {
          navigator.clipboard.writeText(link)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </div>
  )
}

function InviteDialog({ base, myRole, onDone }: { base: string; myRole: string; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState("")
  const [role, setRole] = useState("member")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [link, setLink] = useState("")

  function reset(o: boolean) {
    setOpen(o)
    if (!o) {
      setEmail("")
      setRole("member")
      setError("")
      setLink("")
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError("")
    try {
      const res = await api<{ link: string }>(`${base}/invites`, { method: "POST", body: { email, role } })
      setLink(res.link)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send invite")
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button size="sm" className="h-8" onClick={() => setOpen(true)}><UserPlus /> Invite member</Button>
      <Dialog open={open} onOpenChange={reset}>
        <DialogContent>
          {link ? (
            <>
              <DialogHeader>
                <DialogTitle>Invitation created</DialogTitle>
                <DialogDescription>
                  Send this link to <span className="font-medium text-foreground">{email}</span>. It works once, only for that email, and expires in 7 days.
                </DialogDescription>
              </DialogHeader>
              <CopyLink link={link} />
              <DialogFooter><Button onClick={() => reset(false)}>Done</Button></DialogFooter>
            </>
          ) : (
            <form onSubmit={submit} className="grid gap-4">
              <DialogHeader>
                <DialogTitle>Invite member</DialogTitle>
                <DialogDescription>They&apos;ll join this workspace with the role you pick.</DialogDescription>
              </DialogHeader>
              <div className="grid gap-2">
                <Label htmlFor="invite-email">Email address</Label>
                <Input id="invite-email" type="email" required autoFocus placeholder="name@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="grid gap-2">
                <Label>Role</Label>
                <Select value={role} onValueChange={setRole}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {assignable(myRole).map((r) => (
                      <SelectItem key={r} value={r}>{roleLabel[r]} <span className="text-muted-foreground">· {roleHelp[r]}</span></SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {error && <p className="text-sm text-destructive">{error}</p>}
              <DialogFooter>
                <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Send invitation</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

export default function TeamPage() {
  const { workspace } = useWorkspace()
  return <MemberRedirect ws={workspace.slug}><TeamInner /></MemberRedirect>
}

function TeamInner() {
  const { user, workspace, reload } = useWorkspace()
  const base = `/w/${workspace.slug}`
  const isAdmin = roleRank[workspace.role] >= roleRank.admin
  const [members, setMembers] = useState<Member[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [loading, setLoading] = useState(true)
  const [creators, setCreators] = useState<Creator[]>([])
  const canAssign = roleRank[workspace.role] >= roleRank.management
  const [shareLink, setShareLink] = useState<{ email: string; link: string } | null>(null)

  const load = useCallback(() => {
    api<{ members: Member[]; invites: Invite[] }>(`${base}/members`)
      .then((d) => {
        setMembers(d.members)
        setInvites(d.invites)
      })
      .catch((e) => toast.error(e.message))
      .finally(() => setLoading(false))
    api<{ creators: Creator[] }>(`${base}/creators`).then((d) => setCreators(d.creators)).catch(() => {})
  }, [base])

  async function toggleAccess(c: Creator, userId: string, on: boolean) {
    const userIds = on ? [...c.assignedUserIds, userId] : c.assignedUserIds.filter((id) => id !== userId)
    setCreators((prev) => prev.map((x) => (x.id === c.id ? { ...x, assignedUserIds: userIds } : x)))
    try {
      await api(`${base}/creators/${c.id}/assignments`, { method: "PUT", body: { userIds } })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update access")
      load()
    }
  }

  const scoped = members.filter((m) => m.role === "management" || m.role === "member")

  useEffect(load, [load])

  async function act(fn: () => Promise<unknown>, ok: string) {
    try {
      await fn()
      toast.success(ok)
      load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong")
    }
  }

  const canView = (m: Member) => m.userId !== user.id && roleRank[workspace.role] > roleRank[m.role] && isAdmin
  async function viewAs(m: Member) {
    try {
      await api(`${base}/members/${m.userId}/impersonate`, { method: "POST" })
      clearInboxCache()
      window.location.href = `/crm/${workspace.slug}`
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not log in as this member")
    }
  }
  const canManage = (m: Member) => m.userId !== user.id && roleRank[workspace.role] > roleRank[m.role] && isAdmin

  return (
    <>
      <PageHeader title="Team" description="Members, roles and invitations">
        {isAdmin && <InviteDialog base={base} myRole={workspace.role} onDone={load} />}
      </PageHeader>
      <PageBody>
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Member</TableHead><TableHead>Role</TableHead><TableHead>Joined</TableHead><TableHead /></TableRow>
            </TableHeader>
            <TableBody>
              {loading && (
                <TableRow><TableCell colSpan={4} className="py-8 text-center"><Loader2 className="mx-auto size-4 animate-spin text-muted-foreground" /></TableCell></TableRow>
              )}
              {members.map((m) => (
                <TableRow key={m.userId}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <Avatar className="size-8">
                        {m.photoUrl && <AvatarImage src={m.photoUrl} alt="" />}
                        <AvatarFallback>{initials(m.name || m.email)}</AvatarFallback>
                      </Avatar>
                      <div>
                        <div className="font-medium">{m.name || m.email}{m.userId === user.id && <span className="ml-1.5 text-xs text-muted-foreground">(you)</span>}</div>
                        <div className="text-xs text-muted-foreground">{m.email}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell><Badge variant={m.role === "owner" ? "default" : "secondary"}>{roleLabel[m.role]}</Badge></TableCell>
                  <TableCell className="text-sm text-muted-foreground">{shortDate(m.joinedAt)}</TableCell>
                  <TableCell className="text-right">
                    {(canManage(m) || (m.userId === user.id && m.role !== "owner")) && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon"><MoreHorizontal /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {canView(m) && (
                            <>
                              <DropdownMenuItem onSelect={() => confirm(`Log in as ${m.email}? Changes will be made under their name.`) && viewAs(m)}>Log in as</DropdownMenuItem>
                              <DropdownMenuSeparator />
                            </>
                          )}
                          {canManage(m) && (
                            <>
                              <DropdownMenuSub>
                                <DropdownMenuSubTrigger>Change role</DropdownMenuSubTrigger>
                                <DropdownMenuSubContent>
                                  {assignable(workspace.role).map((r) => (
                                    <DropdownMenuItem key={r} disabled={r === m.role}
                                      onSelect={() => act(() => api(`${base}/members/${m.userId}`, { method: "PATCH", body: { role: r } }), `${m.email} is now ${roleLabel[r]}`)}>
                                      {roleLabel[r]}
                                    </DropdownMenuItem>
                                  ))}
                                </DropdownMenuSubContent>
                              </DropdownMenuSub>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem variant="destructive"
                                onSelect={() => confirm(`Remove ${m.email} from ${workspace.name}?`) && act(() => api(`${base}/members/${m.userId}`, { method: "DELETE" }), "Member removed")}>
                                Remove member
                              </DropdownMenuItem>
                            </>
                          )}
                          {m.userId === user.id && (
                            <DropdownMenuItem variant="destructive"
                              onSelect={() => confirm(`Leave ${workspace.name}?`) && api(`${base}/members/${m.userId}`, { method: "DELETE" }).then(() => (window.location.href = "/crm/new"))}>
                              Leave workspace
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>

        {isAdmin && invites.length > 0 && (
          <Card>
            <CardHeader><CardTitle>Pending invitations</CardTitle><CardDescription>Invites expire after 7 days. Resend creates a fresh link and disables the old one.</CardDescription></CardHeader>
            <CardContent className="px-0">
              <Table>
                <TableHeader><TableRow><TableHead className="pl-6">Email</TableHead><TableHead>Role</TableHead><TableHead>Invited by</TableHead><TableHead>Expires</TableHead><TableHead /></TableRow></TableHeader>
                <TableBody>
                  {invites.map((i) => (
                    <TableRow key={i.id}>
                      <TableCell className="pl-6 font-medium">{i.email}</TableCell>
                      <TableCell><Badge variant="outline">{roleLabel[i.role]}</Badge></TableCell>
                      <TableCell className="text-sm text-muted-foreground">{i.invitedBy}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{shortDate(i.expiresAt)}</TableCell>
                      <TableCell className="pr-6 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon"><MoreHorizontal /></Button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => api<{ link: string }>(`${base}/invites/${i.id}/resend`, { method: "POST" })
                              .then((r) => { setShareLink({ email: i.email, link: r.link }); load() })
                              .catch((e) => toast.error(e.message))}>
                              Resend / copy new link
                            </DropdownMenuItem>
                            <DropdownMenuItem variant="destructive" onSelect={() => act(() => api(`${base}/invites/${i.id}`, { method: "DELETE" }), "Invitation revoked")}>
                              Revoke invitation
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Creator access</CardTitle>
            <CardDescription>Chatters only see the inbox and vault of creators checked here. Owners, admins and managers see all creators.</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {creators.length === 0 ? (
              <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">No creators yet. Connect Fanvue on the Connections page.</p>
            ) : scoped.length === 0 ? (
              <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">No managers or chatters yet. Invite one above.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Member</TableHead>
                    {creators.map((c) => <TableHead key={c.id} className="text-center">{c.displayName || c.handle}{!c.active && " (inactive)"}</TableHead>)}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {scoped.map((m) => (
                    <TableRow key={m.userId}>
                      <TableCell className="font-medium">{m.name || m.email} <span className="text-xs text-muted-foreground">· {roleLabel[m.role]}</span></TableCell>
                      {creators.map((c) => (
                        <TableCell key={c.id} className="text-center">
                          <Checkbox checked={c.assignedUserIds.includes(m.userId)} disabled={!canAssign}
                            onCheckedChange={(v) => toggleAccess(c, m.userId, !!v)} />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Dialog open={!!shareLink} onOpenChange={(o) => { if (!o) { setShareLink(null); reload() } }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>New invitation link</DialogTitle>
              <DialogDescription>Send this to <span className="font-medium text-foreground">{shareLink?.email}</span>. The previous link no longer works.</DialogDescription>
            </DialogHeader>
            {shareLink && <CopyLink link={shareLink.link} />}
          </DialogContent>
        </Dialog>
      </PageBody>
    </>
  )
}
