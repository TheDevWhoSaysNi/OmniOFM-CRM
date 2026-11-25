import { MoreHorizontal, UserPlus } from "lucide-react"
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
import { creators, initials, team } from "@/lib/mock"

function InviteDialog() {
  return (
    <Dialog>
      <DialogTrigger asChild><Button size="sm" className="h-8"><UserPlus /> Invite</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Invite team member</DialogTitle><DialogDescription>They&apos;ll get an email with a link to join.</DialogDescription></DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2"><Label>Email</Label><Input type="email" placeholder="name@email.com" /></div>
          <div className="grid gap-2"><Label>Role</Label>
            <Select defaultValue="chatter"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="admin">Admin</SelectItem><SelectItem value="manager">Manager</SelectItem><SelectItem value="chatter">Chatter</SelectItem></SelectContent>
            </Select>
          </div>
          <div className="grid gap-2"><Label>Creator access</Label>
            <div className="grid grid-cols-2 gap-2 rounded-lg border p-3">
              {creators.map((c) => <label key={c.id} className="flex items-center gap-2 text-sm"><Checkbox /> {c.name}</label>)}
            </div>
          </div>
        </div>
        <DialogFooter><Button>Send invite</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const statusStyle: Record<string, string> = { "On shift": "bg-emerald-500/10 text-emerald-700", Active: "", Offline: "text-muted-foreground", Invited: "bg-amber-500/10 text-amber-700" }

export default function TeamPage() {
  const chatters = team.filter((t) => t.role === "Chatter" || t.role === "Manager")
  return (
    <>
      <PageHeader title="Team" description="Members, roles and creator access"><InviteDialog /></PageHeader>
      <PageBody>
        <Card className="py-0">
          <Table>
            <TableHeader><TableRow><TableHead>Member</TableHead><TableHead>Role</TableHead><TableHead>Creators</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {team.map((m) => (
                <TableRow key={m.email}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <Avatar className="size-8"><AvatarFallback>{initials(m.name === "—" ? m.email : m.name)}</AvatarFallback></Avatar>
                      <div><div className="font-medium">{m.name}</div><div className="text-xs text-muted-foreground">{m.email}</div></div>
                    </div>
                  </TableCell>
                  <TableCell><Badge variant={m.role === "Owner" ? "default" : "secondary"}>{m.role}</Badge></TableCell>
                  <TableCell className="text-sm">{m.creators}</TableCell>
                  <TableCell><Badge variant="outline" className={statusStyle[m.status]}>{m.status}</Badge></TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon"><MoreHorizontal /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem>Change role</DropdownMenuItem>
                        <DropdownMenuItem>Edit creator access</DropdownMenuItem>
                        <DropdownMenuItem className="text-red-600">Remove</DropdownMenuItem>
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
