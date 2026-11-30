"use client"

import { useEffect, useState } from "react"
import { Split } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useWorkspace } from "@/components/workspace-provider"
import { api, roleRank } from "@/lib/api"

type Member = { userId: string; email: string; name: string; role: string }

// Split inbox (Infloww-style): share one creator's fans between up to 9 chatters. Best spenders are dealt out first so
// everyone gets a fair mix. Each chatter then uses the "Mine" chip to see only their own fans. Managers and above only.
export function SplitInbox({ base, creatorId, onDone }: { base: string; creatorId: string; onDone: () => void }) {
  const { workspace } = useWorkspace()
  const [open, setOpen] = useState(false)
  const [members, setMembers] = useState<Member[]>([])
  const [creators, setCreators] = useState<{ id: string; displayName: string; handle: string }[]>([])
  const [picked, setPicked] = useState<string[]>([])
  const [creator, setCreator] = useState("")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open && members.length === 0) api<{ members: Member[] }>(`${base}/members`).then((d) => setMembers(d.members)).catch(() => {})
  }, [open, base, members.length])
  useEffect(() => {
    if (open && creators.length === 0) api<{ creators: typeof creators }>(`${base}/creators`).then((d) => setCreators(d.creators)).catch(() => {})
  }, [open, base, creators.length])
  useEffect(() => { if (open) setCreator(creatorId !== "all" ? creatorId : creators[0]?.id ?? "") }, [open, creatorId, creators])

  if (roleRank[workspace.role] < roleRank.management || workspace.id === "demo") return null

  async function apply(userIds: string[]) {
    setBusy(true)
    try {
      const r = await api<{ fans: number }>(`${base}/creators/${creator}/split`, { method: "POST", body: { userIds } })
      toast.success(userIds.length ? `Split ${r.fans} fans between ${userIds.length} chatters` : "Split cleared")
      setOpen(false)
      onDone()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not split the inbox")
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Tooltip><TooltipTrigger asChild>
        <Button variant="secondary" size="icon" className="size-8" aria-label="Split inbox" onClick={() => setOpen(true)}><Split className="size-3.5" /></Button>
      </TooltipTrigger><TooltipContent>Split inbox between chatters</TooltipContent></Tooltip>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Split inbox</DialogTitle>
            <DialogDescription>Share a creator&apos;s fans between chatters (up to 9). Best spenders are dealt out first, so everyone gets a fair mix.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Select value={creator} onValueChange={setCreator}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Creator" /></SelectTrigger>
              <SelectContent>{creators.map((c) => <SelectItem key={c.id} value={c.id}>{c.displayName || c.handle}</SelectItem>)}</SelectContent>
            </Select>
            <div className="grid max-h-56 gap-1 overflow-y-auto">
              {members.map((m) => (
                <label key={m.userId} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                  <input type="checkbox" checked={picked.includes(m.userId)} disabled={!picked.includes(m.userId) && picked.length >= 9}
                    onChange={(e) => setPicked(e.target.checked ? [...picked, m.userId] : picked.filter((id) => id !== m.userId))} />
                  <span className="font-medium">{m.name || m.email}</span>
                  <span className="text-xs text-muted-foreground">{m.role}</span>
                </label>
              ))}
            </div>
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button variant="ghost" disabled={busy || !creator} onClick={() => apply([])}>Clear split</Button>
            <Button disabled={busy || !creator || picked.length === 0} onClick={() => apply(picked)}>Split between {picked.length || "…"} chatters</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
