"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { CalendarDays, ChevronsUpDown, Clock, History, Plus, Trash2, Users } from "lucide-react"
import { toast } from "sonner"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { PageBody, PageHeader } from "@/components/page-header"
import { useWorkspace } from "@/components/workspace-provider"
import { api, ApiError, roleLabel, roleRank } from "@/lib/api"
import { initials } from "@/lib/utils"

type Slot = { id: string; userId: string; userName: string; creatorId: string | null; weekday: number; startMin: number; endMin: number }
type ShiftLog = { id: string; userId: string; userName: string; userEmail: string; role: string; startedAt: string; endedAt: string | null; durationSec: number }
type Member = { userId: string; name: string; email: string }
type Creator = { id: string; displayName: string }

type DetailTarget =
  | { kind: "shift"; shift: ShiftLog }
  | { kind: "slot"; slot: Slot }
  | null

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]

const weekDateLabel = (weekday: number) => {
  const now = new Date()
  const today = now.getDay()
  const diffToMon = today === 0 ? -6 : 1 - today
  const offset = weekday === 0 ? 6 : weekday - 1
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMon + offset)
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

// 12-hour like the Discord schedule: 9 AM, 5:30 PM, 12 AM (1440 = end of day = 12 AM).
const hhmm = (min: number) => {
  const h = Math.floor(min / 60) % 24, m = min % 60
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`
}
// "America/New_York" -> "EST" or "EDT" depending on the date, so the label is right all year.
const tzAbbr = (tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? tz
const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m }
const slotHours = (startMin: number, endMin: number) => {
  const diff = endMin >= startMin ? endMin - startMin : 1440 - startMin + endMin
  const h = diff / 60
  return Number.isInteger(h) ? `${h}h` : `${h.toFixed(1)}h`
}
const formatDurationSec = (sec: number) => {
  if (sec <= 0) return "0m"
  if (sec < 60) return `${sec}s`
  const mins = Math.floor(sec / 60)
  if (mins < 60) return `${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}
const formatDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })
const formatTime = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true })

export default function SchedulePage() {
  const { workspace, user } = useWorkspace()
  // Same wording as the Discord schedule: "4 PM EST - 12 AM EST".
  const tz = tzAbbr(workspace.timezone)
  const rng = (startMin: number, endMin: number) => `${hhmm(startMin)} ${tz} – ${hhmm(endMin)} ${tz}`
  const canEdit = roleRank[workspace.role] >= roleRank.management
  const base = `/w/${workspace.slug}`

  const [tab, setTab] = useState<"roster" | "history">("roster")
  const [days, setDays] = useState("30")
  const [shifts, setShifts] = useState<ShiftLog[]>([])
  const [slots, setSlots] = useState<Slot[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [creators, setCreators] = useState<Creator[]>([])
  const [selectedDays, setSelectedDays] = useState<number[]>([1])
  const [selectedUsers, setSelectedUsers] = useState<string[]>([])
  const [form, setForm] = useState({ creatorId: "any", start: "09:00", end: "17:00" })
  const [saving, setSaving] = useState(false)
  const [filterUser, setFilterUser] = useState<string>("all")
  const [detail, setDetail] = useState<DetailTarget>(null)
  const [pendingDelete, setPendingDelete] = useState<Slot | null>(null)

  const loadRoster = useCallback(() => {
    api<{ slots: Slot[] }>(`${base}/schedule`).then((d) => setSlots(d.slots)).catch(() => {})
  }, [base])

  const loadHistory = useCallback(() => {
    api<{ shifts: ShiftLog[] }>(`${base}/shifts?days=${days}`).then((d) => setShifts(d.shifts)).catch(() => {})
  }, [base, days])

  useEffect(() => {
    loadRoster()
    if (!canEdit) return
    api<{ members: Member[] }>(`${base}/members`).then((d) => setMembers(d.members)).catch(() => {})
    api<{ creators: Creator[] }>(`${base}/creators`).then((d) => setCreators(d.creators)).catch(() => {})
  }, [loadRoster, base, canEdit])

  useEffect(() => {
    loadHistory()
  }, [loadHistory, workspace.onShift])

  const toggleDay = (d: number) => {
    setSelectedDays((prev) => (prev.includes(d) ? (prev.length > 1 ? prev.filter((x) => x !== d) : prev) : [...prev, d]))
  }

  const toggleUser = (id: string) => {
    setSelectedUsers((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  async function add() {
    if (selectedUsers.length === 0) return toast.error("Pick at least one person")
    if (selectedDays.length === 0) return toast.error("Pick at least one day")
    const startMin = toMin(form.start)
    const endMin = toMin(form.end)
    if (startMin === endMin) return toast.error("Start and end time cannot be the same")
    setSaving(true)
    const pairs = selectedUsers.flatMap((userId) => selectedDays.map((weekday) => ({ userId, weekday })))
    try {
      await Promise.all(
        pairs.map(({ userId, weekday }) =>
          api(`${base}/schedule`, {
            method: "POST",
            body: {
              userId,
              creatorId: form.creatorId === "any" ? null : form.creatorId,
              weekday,
              startMin,
              endMin,
            },
          }),
        ),
      )
      toast.success(pairs.length === 1 ? "Shift added" : `${pairs.length} shifts added`)
      loadRoster()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not add the shift")
    } finally {
      setSaving(false)
    }
  }

  async function remove(id: string) {
    try {
      await api(`${base}/schedule/${id}`, { method: "DELETE" })
      toast.success("Shift removed")
      if (detail?.kind === "slot" && detail.slot.id === id) setDetail(null)
      loadRoster()
    } catch {
      toast.error("Could not remove shift")
    }
  }

  const creatorName = (id: string | null) => (id ? creators.find((c) => c.id === id)?.displayName ?? "One creator" : "All creators")
  const today = new Date().getDay()

  const visibleShifts = useMemo(() => {
    if (filterUser === "all") return shifts
    if (filterUser === "mine") return shifts.filter((s) => s.userId === user.id)
    return shifts.filter((s) => s.userId === filterUser)
  }, [shifts, filterUser, user.id])

  const visibleSlots = useMemo(() => {
    const filtered =
      filterUser === "all"
        ? slots
        : filterUser === "mine"
          ? slots.filter((s) => s.userId === user.id)
          : slots.filter((s) => s.userId === filterUser)
    return [...filtered].sort((a, b) => {
      const ai = WEEK_ORDER.indexOf(a.weekday)
      const bi = WEEK_ORDER.indexOf(b.weekday)
      return ai !== bi ? ai - bi : a.startMin - b.startMin
    })
  }, [slots, filterUser, user.id])

  const totalHistoryHours = useMemo(() => {
    const sec = visibleShifts.reduce((acc, s) => acc + s.durationSec, 0)
    const h = sec / 3600
    return h < 0.1 && sec > 0 ? formatDurationSec(sec) : `${h.toFixed(1)}h`
  }, [visibleShifts])

  const activeCount = useMemo(() => visibleShifts.filter((s) => !s.endedAt).length, [visibleShifts])

  const totalRosterHours = useMemo(() => {
    const mins = visibleSlots.reduce((acc, s) => acc + (s.endMin >= s.startMin ? s.endMin - s.startMin : 1440 - s.startMin + s.endMin), 0)
    return (mins / 60).toFixed(mins % 60 === 0 ? 0 : 1)
  }, [visibleSlots])

  const detailUserId = detail ? (detail.kind === "shift" ? detail.shift.userId : detail.slot.userId) : null
  const detailUserName = detail ? (detail.kind === "shift" ? detail.shift.userName : detail.slot.userName) : ""
  const detailUserShifts = useMemo(
    () => (detailUserId ? shifts.filter((s) => s.userId === detailUserId) : []),
    [shifts, detailUserId],
  )
  const detailUserSlots = useMemo(
    () =>
      detailUserId
        ? slots
            .filter((s) => s.userId === detailUserId)
            .sort((a, b) => WEEK_ORDER.indexOf(a.weekday) - WEEK_ORDER.indexOf(b.weekday) || a.startMin - b.startMin)
        : [],
    [slots, detailUserId],
  )
  const detailUserTotalSec = useMemo(
    () => detailUserShifts.reduce((acc, s) => acc + s.durationSec, 0),
    [detailUserShifts],
  )

  return (
    <>
      <PageHeader title="Shifts & schedule" description={`Clock-in history and weekly roster in ${workspace.timezone} (${tzAbbr(workspace.timezone)}).`} />
      <PageBody>
        <Tabs value={tab} onValueChange={(v) => setTab(v as "roster" | "history")} className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <TabsList>
              <TabsTrigger value="roster" className="gap-1.5">
                <CalendarDays className="size-3.5" /> Weekly roster
              </TabsTrigger>
              <TabsTrigger value="history" className="gap-1.5">
                <History className="size-3.5" /> Shift history
              </TabsTrigger>
            </TabsList>

            <div className="flex flex-wrap items-center gap-1.5">
              {tab === "history" && (
                <Select value={days} onValueChange={setDays}>
                  <SelectTrigger className="h-8 w-32 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="7">Last 7 days</SelectItem>
                    <SelectItem value="30">Last 30 days</SelectItem>
                    <SelectItem value="90">Last 90 days</SelectItem>
                    <SelectItem value="365">Last 1 year</SelectItem>
                  </SelectContent>
                </Select>
              )}
              <Button size="sm" variant={filterUser === "all" ? "default" : "outline"} className="h-8 text-xs" onClick={() => setFilterUser("all")}>
                All
              </Button>
              <Button size="sm" variant={filterUser === "mine" ? "default" : "outline"} className="h-8 text-xs" onClick={() => setFilterUser("mine")}>
                My shifts
              </Button>
              {canEdit && members.length > 0 && (
                <Select value={filterUser !== "all" && filterUser !== "mine" ? filterUser : ""} onValueChange={(v) => setFilterUser(v || "all")}>
                  <SelectTrigger className="h-8 w-40 text-xs">
                    <SelectValue placeholder="Filter by person" />
                  </SelectTrigger>
                  <SelectContent>
                    {members.map((m) => (
                      <SelectItem key={m.userId} value={m.userId}>{m.name || m.email}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>

          <TabsContent value="history" className="grid gap-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="outline" className="gap-1.5 font-normal">
                <History className="size-3" /> {visibleShifts.length} {visibleShifts.length === 1 ? "shift" : "shifts"}
              </Badge>
              <Badge variant="outline" className="gap-1.5 font-normal">
                <Clock className="size-3" /> {totalHistoryHours} logged
              </Badge>
              {activeCount > 0 && (
                <Badge variant="outline" className="gap-1.5 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                  <span className="size-1.5 rounded-full bg-emerald-500" /> {activeCount} active now
                </Badge>
              )}
            </div>

            {/* Phones: one card per clock-in instead of a wide table */}
            <div className="grid gap-2 md:hidden">
              {visibleShifts.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">No clock-ins recorded in this period.</p>}
              {visibleShifts.map((s) => (
                <button key={s.id} type="button" onClick={() => setDetail({ kind: "shift", shift: s })} className="grid gap-1.5 rounded-lg border p-3 text-left">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <Avatar className="size-7 rounded-md"><AvatarFallback className="rounded-md text-[11px]">{initials(s.userName)}</AvatarFallback></Avatar>
                      <span className="truncate font-medium">{s.userName}{s.userId === user.id && <span className="ml-1 text-xs font-normal text-muted-foreground">(you)</span>}</span>
                    </div>
                    {s.endedAt
                      ? <Badge variant="outline" className="shrink-0 text-muted-foreground">Completed</Badge>
                      : <Badge variant="outline" className="shrink-0 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">On shift</Badge>}
                  </div>
                  <div className="text-sm">{formatDate(s.startedAt)}</div>
                  <div className="font-mono text-xs text-muted-foreground">{formatTime(s.startedAt)} – {s.endedAt ? formatTime(s.endedAt) : "now"} · {formatDurationSec(s.durationSec)}</div>
                </button>
              ))}
            </div>

            <Card className="hidden py-0 md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Member</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Clock in</TableHead>
                    <TableHead>Clock out</TableHead>
                    <TableHead>Duration</TableHead>
                    <TableHead className="text-right">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleShifts.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                        No clock-ins recorded in this period.
                      </TableCell>
                    </TableRow>
                  ) : (
                    visibleShifts.map((s) => (
                      <TableRow
                        key={s.id}
                        className="cursor-pointer"
                        onClick={() => setDetail({ kind: "shift", shift: s })}
                      >
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            <Avatar className="size-7 rounded-md">
                              <AvatarFallback className="rounded-md text-[11px]">{initials(s.userName)}</AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                              <div className="truncate font-medium">
                                {s.userName}
                                {s.userId === user.id && <span className="ml-1 text-xs text-muted-foreground">(you)</span>}
                              </div>
                              <div className="truncate text-xs text-muted-foreground">{roleLabel[s.role] ?? s.role}</div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-sm">{formatDate(s.startedAt)}</TableCell>
                        <TableCell className="font-mono text-xs">{formatTime(s.startedAt)}</TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {s.endedAt ? formatTime(s.endedAt) : "—"}
                        </TableCell>
                        <TableCell className="font-mono text-xs">{formatDurationSec(s.durationSec)}</TableCell>
                        <TableCell className="text-right">
                          {s.endedAt ? (
                            <Badge variant="outline" className="text-muted-foreground">Completed</Badge>
                          ) : (
                            <Badge variant="outline" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">On shift</Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </Card>
          </TabsContent>

          <TabsContent value="roster" className="grid gap-4">
            {canEdit && (
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">Add a shift</CardTitle>
                      <CardDescription>Select one or more people and days to repeat weekly.</CardDescription>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs">
                      <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => setSelectedDays([1, 2, 3, 4, 5])}>
                        Weekdays
                      </Button>
                      <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => setSelectedDays([6, 0])}>
                        Weekend
                      </Button>
                      <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => setSelectedDays(WEEK_ORDER)}>
                        Every day
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="grid gap-4">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_auto_auto]">
                    <div className="grid gap-1.5">
                      <Label className="text-xs text-muted-foreground">People</Label>
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button type="button" variant="outline" className="w-full justify-between font-normal">
                            <span className="truncate">
                              {selectedUsers.length === 0
                                ? "Pick people"
                                : selectedUsers
                                    .map((id) => {
                                      const m = members.find((x) => x.userId === id)
                                      return m?.name || m?.email || ""
                                    })
                                    .filter(Boolean)
                                    .join(", ")}
                            </span>
                            <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent align="start" className="w-64 p-2">
                          <div className="mb-1.5 flex items-center justify-between border-b pb-1.5 text-xs">
                            <button
                              type="button"
                              className="font-medium text-brand hover:underline"
                              onClick={() => setSelectedUsers(members.map((m) => m.userId))}
                            >
                              Select all
                            </button>
                            <button
                              type="button"
                              className="text-muted-foreground hover:text-foreground"
                              onClick={() => setSelectedUsers([])}
                            >
                              Clear
                            </button>
                          </div>
                          <div className="grid max-h-56 gap-0.5 overflow-y-auto">
                            {members.map((m) => {
                              const checked = selectedUsers.includes(m.userId)
                              return (
                                <label
                                  key={m.userId}
                                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
                                >
                                  <Checkbox checked={checked} onCheckedChange={() => toggleUser(m.userId)} />
                                  <span className="truncate">{m.name || m.email}</span>
                                </label>
                              )
                            })}
                          </div>
                        </PopoverContent>
                      </Popover>
                    </div>
                    <div className="grid gap-1.5">
                      <Label className="text-xs text-muted-foreground">Creator coverage</Label>
                      <Select value={form.creatorId} onValueChange={(v) => setForm({ ...form, creatorId: v })}>
                        <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="any">All creators</SelectItem>
                          {creators.map((c) => <SelectItem key={c.id} value={c.id}>{c.displayName}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-1.5">
                      <Label className="text-xs text-muted-foreground">Start</Label>
                      <Input type="time" className="w-full min-w-36" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
                    </div>
                    <div className="grid gap-1.5">
                      <Label className="text-xs text-muted-foreground">End</Label>
                      <Input type="time" className="w-full min-w-36" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
                    </div>
                    <div className="flex items-end">
                      <Button onClick={add} disabled={saving} className="w-full lg:w-auto">
                        <Plus className="size-4" />
                        {saving
                          ? "Adding…"
                          : selectedUsers.length * selectedDays.length > 1
                            ? `Add ${selectedUsers.length * selectedDays.length} shifts`
                            : "Add shift"}
                      </Button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-xs text-muted-foreground">Days:</span>
                    {WEEK_ORDER.map((d) => {
                      const active = selectedDays.includes(d)
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => toggleDay(d)}
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                            active
                              ? "border-brand bg-brand text-brand-foreground"
                              : "border-border bg-background text-muted-foreground hover:bg-muted"
                          }`}
                        >
                          {SHORT_DAYS[d]} <span className={active ? "opacity-85" : "text-muted-foreground/80"}>· {weekDateLabel(d)}</span>
                        </button>
                      )
                    })}
                  </div>
                </CardContent>
              </Card>
            )}

            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="outline" className="gap-1.5 font-normal">
                <CalendarDays className="size-3" /> {visibleSlots.length} {visibleSlots.length === 1 ? "slot" : "slots"}
              </Badge>
              <Badge variant="outline" className="gap-1.5 font-normal">
                <Clock className="size-3" /> {totalRosterHours}h / week
              </Badge>
              <Badge variant="outline" className="gap-1.5 font-normal">
                <Users className="size-3" /> {new Set(visibleSlots.map((s) => s.userId)).size} scheduled
              </Badge>
            </div>

            {/* Phones: one card per weekly shift instead of a wide table */}
            <div className="grid gap-2 md:hidden">
              {visibleSlots.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">No weekly shifts scheduled.</p>}
              {visibleSlots.map((s) => (
                <div key={s.id} role="button" tabIndex={0} onClick={() => setDetail({ kind: "slot", slot: s })} className="grid gap-1.5 rounded-lg border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-medium">
                      <span>{DAYS[s.weekday]}</span>
                      <span className="text-xs font-normal text-muted-foreground">{weekDateLabel(s.weekday)}</span>
                      {s.weekday === today && <Badge className="h-4 bg-brand px-1.5 text-[10px] text-brand-foreground">Today</Badge>}
                    </div>
                    {canEdit && (
                      <Button size="icon" variant="ghost" className="size-7 text-muted-foreground hover:text-destructive" aria-label="Remove shift"
                        onClick={(e) => { e.stopPropagation(); setPendingDelete(s) }}><Trash2 className="size-4" /></Button>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-sm">
                    <Avatar className="size-6 rounded-md"><AvatarFallback className="rounded-md text-[10px]">{initials(s.userName)}</AvatarFallback></Avatar>
                    <span className="font-medium">{s.userName}{s.userId === user.id && <span className="ml-1 text-xs font-normal text-muted-foreground">(you)</span>}</span>
                  </div>
                  <div className="font-mono text-xs">{rng(s.startMin, s.endMin)} · {slotHours(s.startMin, s.endMin)}</div>
                  <div><Badge variant="outline" className="font-normal">{creatorName(s.creatorId)}</Badge></div>
                </div>
              ))}
            </div>

            <Card className="hidden py-0 md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Day</TableHead>
                    <TableHead>Member</TableHead>
                    <TableHead>Hours</TableHead>
                    <TableHead>Duration</TableHead>
                    <TableHead>Creator coverage</TableHead>
                    {canEdit && <TableHead className="text-right" />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleSlots.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={canEdit ? 6 : 5} className="py-8 text-center text-sm text-muted-foreground">
                        No weekly shifts scheduled.
                      </TableCell>
                    </TableRow>
                  ) : (
                    visibleSlots.map((s) => (
                      <TableRow
                        key={s.id}
                        className="cursor-pointer"
                        onClick={() => setDetail({ kind: "slot", slot: s })}
                      >
                        <TableCell>
                          <div className="flex items-center gap-2 font-medium">
                            <span>{DAYS[s.weekday]}</span>
                            <span className="text-xs font-normal text-muted-foreground">{weekDateLabel(s.weekday)}</span>
                            {s.weekday === today && (
                              <Badge className="h-4 bg-brand px-1.5 text-[10px] text-brand-foreground">Today</Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <Avatar className="size-6 rounded-md">
                              <AvatarFallback className="rounded-md text-[10px]">{initials(s.userName)}</AvatarFallback>
                            </Avatar>
                            <span className="font-medium">
                              {s.userName}
                              {s.userId === user.id && <span className="ml-1 text-xs text-muted-foreground">(you)</span>}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-xs">{rng(s.startMin, s.endMin)}</TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">{slotHours(s.startMin, s.endMin)}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className="font-normal">{creatorName(s.creatorId)}</Badge>
                        </TableCell>
                        {canEdit && (
                          <TableCell className="text-right">
                            <Button
                              size="icon"
                              variant="ghost"
                              className="size-7 text-muted-foreground hover:text-destructive"
                              aria-label="Remove shift"
                              onClick={(e) => {
                                e.stopPropagation()
                                setPendingDelete(s)
                              }}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </Card>
          </TabsContent>
        </Tabs>
      </PageBody>

      <Sheet open={detail !== null} onOpenChange={(open) => !open && setDetail(null)}>
        <SheetContent className="overflow-y-auto sm:max-w-md">
          {detail && (
            <>
              <SheetHeader>
                <div className="flex items-center gap-3">
                  <Avatar className="size-10 rounded-lg">
                    <AvatarFallback className="rounded-lg">{initials(detailUserName)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <SheetTitle className="truncate">{detailUserName}</SheetTitle>
                    <SheetDescription className="truncate">
                      {detail.kind === "shift"
                        ? `${roleLabel[detail.shift.role] ?? detail.shift.role} · ${detail.shift.userEmail}`
                        : "Weekly roster shift"}
                    </SheetDescription>
                  </div>
                </div>
              </SheetHeader>

              <div className="grid gap-5 px-4 pb-6 text-sm">
                {detail.kind === "shift" ? (
                  <div className="grid gap-2 rounded-lg border bg-muted/30 p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">Shift record</span>
                      {detail.shift.endedAt ? (
                        <Badge variant="outline">Completed</Badge>
                      ) : (
                        <Badge variant="outline" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">On shift</Badge>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                      <div>
                        <div className="text-muted-foreground">Date</div>
                        <div className="font-medium">{formatDate(detail.shift.startedAt)}</div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Duration</div>
                        <div className="font-mono font-medium">{formatDurationSec(detail.shift.durationSec)}</div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Clock in</div>
                        <div className="font-mono font-medium">{formatTime(detail.shift.startedAt)}</div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Clock out</div>
                        <div className="font-mono font-medium">{detail.shift.endedAt ? formatTime(detail.shift.endedAt) : "Active"}</div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid gap-2 rounded-lg border bg-muted/30 p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">Scheduled slot</span>
                      {canEdit && (
                        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-destructive hover:text-destructive" onClick={() => setPendingDelete(detail.slot)}>
                          <Trash2 className="size-3.5" /> Remove
                        </Button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                      <div>
                        <div className="text-muted-foreground">Day</div>
                        <div className="font-medium">{DAYS[detail.slot.weekday]}</div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Hours</div>
                        <div className="font-mono font-medium">{rng(detail.slot.startMin, detail.slot.endMin)} ({slotHours(detail.slot.startMin, detail.slot.endMin)})</div>
                      </div>
                      <div className="col-span-2">
                        <div className="text-muted-foreground">Creator coverage</div>
                        <div className="font-medium">{creatorName(detail.slot.creatorId)}</div>
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Weekly schedule</span>
                    <span className="text-xs text-muted-foreground">{detailUserSlots.length} {detailUserSlots.length === 1 ? "day" : "days"}</span>
                  </div>
                  {detailUserSlots.length === 0 ? (
                    <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">No recurring weekly shifts assigned.</p>
                  ) : (
                    <div className="grid gap-1.5">
                      {detailUserSlots.map((slot) => (
                        <div key={slot.id} className="flex items-center justify-between rounded-md border px-3 py-2 text-xs">
                          <div>
                            <span className="font-medium">{DAYS[slot.weekday]}</span>
                            <span className="ml-2 text-muted-foreground">{creatorName(slot.creatorId)}</span>
                          </div>
                          <span className="font-mono">{rng(slot.startMin, slot.endMin)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Recent clock-ins ({days}d)</span>
                    <span className="text-xs text-muted-foreground">{formatDurationSec(detailUserTotalSec)} total</span>
                  </div>
                  {detailUserShifts.length === 0 ? (
                    <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">No clock-ins in the last {days} days.</p>
                  ) : (
                    <div className="grid gap-1.5">
                      {detailUserShifts.slice(0, 15).map((sh) => (
                        <div key={sh.id} className="flex items-center justify-between rounded-md border px-3 py-2 text-xs">
                          <div>
                            <div className="font-medium">{formatDate(sh.startedAt)}</div>
                            <div className="font-mono text-[11px] text-muted-foreground">
                              {formatTime(sh.startedAt)} – {sh.endedAt ? formatTime(sh.endedAt) : "Active"}
                            </div>
                          </div>
                          <Badge variant="outline" className="font-mono font-normal">
                            {formatDurationSec(sh.durationSec)}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Remove scheduled shift?"
        description={pendingDelete ? `Remove ${pendingDelete.userName}'s ${DAYS[pendingDelete.weekday]} shift (${rng(pendingDelete.startMin, pendingDelete.endMin)})?` : ""}
        confirmLabel="Remove"
        onConfirm={async () => {
          if (pendingDelete) await remove(pendingDelete.id)
        }}
        onClose={() => setPendingDelete(null)}
      />
    </>
  )
}
