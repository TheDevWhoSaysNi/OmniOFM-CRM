"use client"

import { useState } from "react"
import { MoreHorizontal, UserPlus } from "lucide-react"
import { toast } from "sonner"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageBody, PageHeader } from "@/components/page-header"
import { creators, initials, team as initialTeam } from "@/lib/mock"

const roleLabel: Record<string, string> = {
  Owner: "Owner (Account Owner)",
  Admin: "Admin",
  Manager: "Manager (Management)",
  Chatter: "Chatter (Member)",
}

function InviteDialog({ onInvite }: { onInvite: (email: string, role: string, creatorNames: string[]) => void }) {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState("")
  const [role, setRole] = useState("Chatter")
  const [selected, setSelected] = useState<string[]>([])

  function toggleCreator(first: string, checked: boolean) {
    setSelected((prev) => (checked ? [...prev, first] : prev.filter((x) => x !== first)))
  }

  function submit() {
    if (!email.trim()) return
    onInvite(email.trim(), role, selected)
    setEmail("")
    setSelected([])
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" className="h-8"><UserPlus /> Add login / invite</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create login or invite member</DialogTitle>
          <DialogDescription>Assign Account Owner, Admin, Management, or Chatter access.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2"><Label>Email</Label><Input type="email" placeholder="name@email.com" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div className="grid gap-2"><Label>Role</Label>
            <Select value={role} onValueChange={setRole}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="Owner">Owner (Account Owner)</SelectItem>
                <SelectItem value="Admin">Admin</SelectItem>
                <SelectItem value="Manager">Manager (Management)</SelectItem>
                <SelectItem value="Chatter">Chatter (Member)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2"><Label>Creator access</Label>
            <div className="grid grid-cols-2 gap-2 rounded-lg border p-3">
              {creators.map((c) => {
                const first = c.name.split(" ")[0]
                return (
                  <label key={c.id} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={selected.includes(first)} onCheckedChange={(v) => toggleCreator(first, !!v)} /> {c.name}
                  </label>
                )
              })}
            </div>
          </div>
        </div>
        <DialogFooter><Button onClick={submit}>Send invite</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const statusStyle: Record<string, string> = { "On shift": "bg-emerald-500/10 text-emerald-700", Active: "", Offline: "text-muted-foreground", Invited: "bg-amber-500/10 text-amber-700" }

export default function TeamPage() {
  const [members, setMembers] = useState(initialTeam)
  const chatters = members.filter((t) => t.role === "Chatter" || t.role === "Manager")

  function handleInvite(email: string, role: string, creatorNames: string[]) {
    const scope = role === "Owner" || role === "Admin" ? "All" : creatorNames.length ? creatorNames.join(", ") : "Unassigned"
    setMembers((prev) => [...prev, { name: "—", email, role, creators: scope, status: "Invited" }])
    toast(`Invite sent to ${email} as ${role}`)
  }

  return (
    <>
      <PageHeader title="Team" description="Additional logins, roles and creator access">
        <InviteDialog onInvite={handleInvite} />
      </PageHeader>
      <PageBody>
        <Card className="py-0">
          <Table>
            <TableHeader><TableRow><TableHead>Member</TableHead><TableHead>Role</TableHead><TableHead>Creators</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {members.map((m) => (
                <TableRow key={m.email}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <Avatar className="size-8"><AvatarFallback>{initials(m.name === "—" ? m.email : m.name)}</AvatarFallback></Avatar>
                      <div><div className="font-medium">{m.name}</div><div className="text-xs text-muted-foreground">{m.email}</div></div>
                    </div>
                  </TableCell>
                  <TableCell><Badge variant={m.role === "Owner" ? "default" : "secondary"}>{roleLabel[m.role] ?? m.role}</Badge></TableCell>
                  <TableCell className="text-sm">{m.creators}</TableCell>
                  <TableCell><Badge variant="outline" className={statusStyle[m.status]}>{m.status}</Badge></TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon"><MoreHorizontal /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => toast(`Invite link copied for ${m.email}`)}>Copy invite link</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => toast("Role updated")}>Change role</DropdownMenuItem>
                        <DropdownMenuItem className="text-red-600" onClick={() => { setMembers((prev) => prev.filter((x) => x.email !== m.email)); toast(`Removed ${m.email}`) }}>Remove</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
        <Card>
          <CardHeader><CardTitle>Creator access matrix</CardTitle><CardDescription>Chatters only see creators checked here.</CardDescription></CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Member</TableHead>{creators.map((c) => <TableHead key={c.id} className="text-center">{c.name.split(" ")[0]}</TableHead>)}</TableRow></TableHeader>
              <TableBody>
                {chatters.map((m) => (
                  <TableRow key={m.email}>
                    <TableCell className="font-medium">{m.name === "—" ? m.email : m.name}</TableCell>
                    {creators.map((c) => (
                      <TableCell key={c.id} className="text-center"><Checkbox defaultChecked={m.creators.includes(c.name.split(" ")[0])} /></TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </PageBody>
    </>
  )
}
