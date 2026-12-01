"use client"

import { useCallback, useEffect, useState } from "react"
import { Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageBody, PageHeader } from "@/components/page-header"
import { useWorkspace } from "@/components/workspace-provider"
import { api, ApiError, roleRank } from "@/lib/api"

type Slot = { id: string; userId: string; userName: string; creatorId: string | null; weekday: number; startMin: number; endMin: number }
type Member = { userId: string; name: string; email: string }
type Creator = { id: string; displayName: string }

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`
const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m }

export default function SchedulePage() {
  const { workspace, user } = useWorkspace()
  const demo = workspace.id === "demo"
  const canEdit = roleRank[workspace.role] >= roleRank.management && !demo
  const base = `/w/${workspace.slug}`
  const [slots, setSlots] = useState<Slot[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [creators, setCreators] = useState<Creator[]>([])
  const [form, setForm] = useState({ userId: "", creatorId: "any", weekday: "1", start: "09:00", end: "17:00" })

  const load = useCallback(() => {
    if (demo) return
    api<{ slots: Slot[] }>(`${base}/schedule`).then((d) => setSlots(d.slots)).catch(() => {})
  }, [base, demo])
  useEffect(() => {
    load()
    if (!canEdit) return
    api<{ members: Member[] }>(`${base}/members`).then((d) => setMembers(d.members)).catch(() => {})
    api<{ creators: Creator[] }>(`${base}/creators`).then((d) => setCreators(d.creators)).catch(() => {})
  }, [load, base, canEdit])

  async function add() {
    if (!form.userId) return toast.error("Pick a person")
    try {
      await api(`${base}/schedule`, { method: "POST", body: {
        userId: form.userId, creatorId: form.creatorId === "any" ? null : form.creatorId,
        weekday: Number(form.weekday), startMin: toMin(form.start), endMin: toMin(form.end),
      } })
      toast.success("Shift added")
      load()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not add the shift")
    }
  }
  async function remove(id: string) {
    await api(`${base}/schedule/${id}`, { method: "DELETE" }).catch(() => {})
    load()
  }
  const creatorName = (id: string | null) => (id ? creators.find((c) => c.id === id)?.displayName ?? "One creator" : "All creators")
  const today = new Date().getDay()

  return (
    <>
      <PageHeader title="Shift schedule" description={`Weekly roster in ${workspace.timezone}. Who covers which creator and when.`} />
      <PageBody>
        {canEdit && (
          <Card>
            <CardHeader><CardTitle>Add a shift</CardTitle><CardDescription>Repeats every week.</CardDescription></CardHeader>
            <CardContent className="flex flex-wrap items-end gap-3">
              <Select value={form.userId} onValueChange={(v) => setForm({ ...form, userId: v })}>
                <SelectTrigger className="w-48"><SelectValue placeholder="Person" /></SelectTrigger>
                <SelectContent>{members.map((m) => <SelectItem key={m.userId} value={m.userId}>{m.name || m.email}</SelectItem>)}</SelectContent>
              </Select>
              <Select value={form.creatorId} onValueChange={(v) => setForm({ ...form, creatorId: v })}>
                <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">All creators</SelectItem>
                  {creators.map((c) => <SelectItem key={c.id} value={c.id}>{c.displayName}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={form.weekday} onValueChange={(v) => setForm({ ...form, weekday: v })}>
                <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                <SelectContent>{DAYS.map((d, i) => <SelectItem key={d} value={String(i)}>{d}</SelectItem>)}</SelectContent>
              </Select>
              <Input type="time" className="w-28" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
              <Input type="time" className="w-28" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
              <Button onClick={add}>Add shift</Button>
            </CardContent>
          </Card>
        )}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => {
            const list = slots.filter((s) => s.weekday === d)
            return (
              <Card key={d} className={d === today ? "border-brand" : ""}>
                <CardHeader className="pb-2"><CardTitle className="text-base">{DAYS[d]}{d === today && <span className="ml-2 text-xs font-normal text-brand">Today</span>}</CardTitle></CardHeader>
                <CardContent className="grid gap-2">
                  {list.length === 0 && <p className="text-sm text-muted-foreground">No shifts.</p>}
                  {list.map((s) => (
                    <div key={s.id} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{s.userName}{s.userId === user.id && <span className="ml-1 text-xs text-muted-foreground">(you)</span>}</div>
                        <div className="text-xs text-muted-foreground">{hhmm(s.startMin)}–{hhmm(s.endMin)} · {creatorName(s.creatorId)}</div>
                      </div>
                      {canEdit && <Button size="icon" variant="ghost" className="size-7" aria-label="Remove shift" onClick={() => remove(s.id)}><Trash2 className="size-4" /></Button>}
                    </div>
                  ))}
                </CardContent>
              </Card>
            )
          })}
        </div>
      </PageBody>
    </>
  )
}
