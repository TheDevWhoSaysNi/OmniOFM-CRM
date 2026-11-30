"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowLeft, Bot, Check, DollarSign, Image as ImageIcon, Lock, MoreVertical, PanelRight, Paperclip, Search, Send, Smile, Sparkles, StickyNote,
} from "lucide-react"
import { toast } from "sonner"
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { PlatformBadge } from "@/components/platform-badge"
import { conversations, creatorById, creators, initials, scripts, threads, usd, vault, type Message } from "@/lib/mock"
import { cn } from "@/lib/utils"
import { useWorkspace } from "@/components/workspace-provider"
import { LiveInbox } from "@/components/inbox/live-inbox"
import { useSearchParams } from "next/navigation"
import { CreatorRail } from "@/components/inbox/creator-rail"

type Note = { body: string; author: string; time: string }

// Real workspaces use the live inbox; /crm/demo keeps the mock demo.
export function Inbox() {
  const { workspace } = useWorkspace()
  const { setOpen } = useSidebar()
  const collapsedOnMount = useRef(false)

  useEffect(() => {
    if (!collapsedOnMount.current) {
      collapsedOnMount.current = true
      setOpen(false)
    }
  }, [setOpen])

  return workspace.id === "demo" ? <DemoInbox /> : <LiveInbox key={workspace.slug} />
}

function DemoInbox() {
  const [tab, setTab] = useState("all")
  const [q, setQ] = useState("")
  const [creator, setCreator] = useState("all")
  // The left sidebar picks the creator via ?creator=<id>
  const creatorParam = useSearchParams().get("creator") ?? "all"
  useEffect(() => setCreator(creatorParam), [creatorParam])
  const [activeId, setActiveId] = useState(conversations[0].id)
  const [bot, setBot] = useState<Record<string, boolean>>(() => Object.fromEntries(conversations.map((c) => [c.id, c.botActive])))
  const [killReason, setKillReason] = useState<Record<string, string>>(() => Object.fromEntries(conversations.map((c) => [c.id, c.botKillReason])))
  const [byThread, setByThread] = useState<Record<string, Message[]>>(threads)
  const [read, setRead] = useState<Record<string, boolean>>({ [conversations[0].id]: true })
  const [tagsByThread, setTagsByThread] = useState<Record<string, string[]>>(() => Object.fromEntries(conversations.map((c) => [c.id, c.tags])))
  const [notesByThread, setNotesByThread] = useState<Record<string, Note[]>>({
    t1: [{ body: "Loves beach content. Works night shifts, best time 9pm–1am EST.", author: "Mia", time: "3 days ago" }],
  })
  const [mobileChat, setMobileChat] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const [text, setText] = useState("")
  const [price, setPrice] = useState("")
  const [attached, setAttached] = useState<(typeof vault)[number] | null>(null)
  const [showFan, setShowFan] = useState(true)

  const list = useMemo(() => conversations.filter((c) => {
    if (q && !c.fan.toLowerCase().includes(q.toLowerCase())) return false
    if (creator !== "all" && c.creatorId !== creator) return false
    if (tab === "unread") return c.unread > 0 && !read[c.id]
    if (tab === "handoff") return c.handoff
    if (tab === "whales") return c.spend >= 1000
    if (tab === "online") return c.online
    return true
  }), [q, creator, tab, read])

  const active = conversations.find((c) => c.id === activeId)!
  const activeCreator = creatorById(active.creatorId)
  const msgs = byThread[activeId] ?? []
  const unreadOf = (c: (typeof conversations)[number]) => (read[c.id] ? 0 : c.unread)
  const totalUnread = conversations.reduce((s, c) => s + unreadOf(c), 0)

  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }) }, [activeId, msgs.length])

  // Picking a creator profile also switches the open chat to that creator's latest chat.
  useEffect(() => {
    if (creator === "all" || active.creatorId === creator) return
    const first = conversations.find((c) => c.creatorId === creator)
    if (first) { setActiveId(first.id); setRead((r) => ({ ...r, [first.id]: true })) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creator])

  function open(id: string) {
    setActiveId(id)
    setRead((r) => ({ ...r, [id]: true }))
    setText(""); setPrice(""); setAttached(null)
    setMobileChat(true)
  }

  const scriptMatches = text.startsWith("/") ? scripts.filter((s) => s.shortcut.startsWith(text.split(" ")[0])) : []

  function send() {
    if (!text.trim() && !attached) return
    const msg: Message = {
      id: crypto.randomUUID(), from: "creator", text, time: "now",
      ...(attached ? { ppv: { title: attached.title, price: Number(price) || attached.price, unlocked: false } } : {}),
    }
    setByThread((t) => ({ ...t, [activeId]: [...(t[activeId] ?? []), msg] }))
    if (bot[activeId]) {
      setBot((b) => ({ ...b, [activeId]: false }))
      setKillReason((r) => ({ ...r, [activeId]: "Human replied" }))
      toast("Bot paused — human reply took over this chat")
    }
    setText(""); setPrice(""); setAttached(null)
  }

  const activeReason = killReason[activeId]

  // Unread per creator, shown as badges on the creators in the left sidebar
  useEffect(() => {
    const counts: Record<string, number> = {}
    conversations.forEach((c) => { counts[c.creatorId] = (counts[c.creatorId] ?? 0) + (read[c.id] ? 0 : c.unread) })
    window.dispatchEvent(new CustomEvent("creator-unread", { detail: counts }))
  }, [read])

  return (
    <div className="flex h-svh min-w-0">
      <CreatorRail />
      {/* Conversation list */}
      <div className={cn("w-full shrink-0 flex-col border-r md:flex md:w-72 lg:w-80", mobileChat ? "hidden" : "flex")}>
        <div className="flex h-14 items-center gap-2 border-b px-3">
          <SidebarTrigger />
          <h1 className="font-display text-lg font-bold tracking-tight">Inbox</h1>
          <Badge variant="secondary" className="ml-auto">{totalUnread} unread</Badge>
        </div>
        <div className="space-y-2 border-b p-3">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input placeholder="Search fans" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Select value={creator} onValueChange={setCreator}>
            <SelectTrigger className="w-full md:hidden"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All creators</SelectItem>
              {creators.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="grid w-full grid-cols-5 text-xs">
              <TabsTrigger value="all" className="text-xs">All</TabsTrigger>
              <TabsTrigger value="unread" className="text-xs">Unread</TabsTrigger>
              <TabsTrigger value="handoff" className="text-xs">Human</TabsTrigger>
              <TabsTrigger value="whales" className="text-xs">Whales</TabsTrigger>
              <TabsTrigger value="online" className="text-xs">Online</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <ScrollArea className="min-h-0 flex-1">
          {list.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">No conversations</p>}
          {list.map((c) => (
            <button key={c.id} onClick={() => open(c.id)}
              className={cn("flex w-full gap-3 border-b px-3 py-3 text-left transition hover:bg-muted/50", c.id === activeId && "bg-muted")}>
              <div className="relative">
                <Avatar><AvatarFallback>{initials(c.fan)}</AvatarFallback></Avatar>
                {c.online && <span className="absolute right-0 bottom-0 size-2.5 rounded-full border-2 border-background bg-emerald-500" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between">
                  <span className={cn("truncate text-sm", unreadOf(c) > 0 ? "font-semibold" : "font-medium")}>{c.fan}</span>
                  <span className="text-xs text-muted-foreground">{c.time}</span>
                </div>
                <p className="truncate text-xs text-muted-foreground">{c.last}</p>
                <div className="mt-1 flex items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">{creatorById(c.creatorId).name.split(" ")[0]}</span>
                  {c.spend > 0 && <span className="text-[11px] font-medium text-money">{usd(c.spend)}</span>}
                  {c.handoff && <Badge variant="destructive" className="h-4 px-1 text-[10px]">Human</Badge>}
                  {bot[c.id] && <Badge variant="secondary" className="h-4 bg-emerald-500/10 px-1 text-[10px] text-emerald-700 dark:text-emerald-300">Bot</Badge>}
                  {unreadOf(c) > 0 && <span className="ml-auto flex size-5 items-center justify-center rounded-full bg-brand font-data text-[10px] text-brand-foreground">{unreadOf(c)}</span>}
                </div>
              </div>
            </button>
          ))}
        </ScrollArea>
      </div>

      {/* Chat */}
      <div className={cn("min-w-0 flex-1 flex-col md:flex", mobileChat ? "flex" : "hidden")}>
        <div className="flex h-14 shrink-0 items-center gap-2.5 border-b px-3 md:gap-3 md:px-4">
          <Button variant="ghost" size="icon" className="size-8 shrink-0 md:hidden" onClick={() => setMobileChat(false)}><ArrowLeft /></Button>
          <Avatar className="size-8 shrink-0"><AvatarFallback>{initials(active.fan)}</AvatarFallback></Avatar>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-sm font-medium">
              <span className="truncate">{active.fan}</span>
              <PlatformBadge platform={active.platform} />
            </div>
            <div className="truncate text-xs text-muted-foreground">Chatting as {activeCreator.name} · {active.online ? "Online now" : "Offline"}</div>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {!bot[activeId] && activeReason && (
              <Badge variant="secondary" className="hidden bg-amber-500/10 text-[11px] text-amber-700 sm:inline-flex dark:text-amber-300">
                Bot paused · {activeReason}
              </Badge>
            )}
            <div className="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm">
              <Bot className="size-4" />
              <span className="hidden sm:inline">{active.botProvider}</span>
              <Switch
                checked={!!bot[activeId]}
                onCheckedChange={(v) => {
                  setBot({ ...bot, [activeId]: v })
                  setKillReason({ ...killReason, [activeId]: v ? "" : "Manual kill" })
                  toast(v ? `${active.botProvider} resumed` : `${active.botProvider} paused manually`)
                }}
              />
            </div>
            <Button variant="ghost" size="icon" className="hidden xl:inline-flex" onClick={() => setShowFan(!showFan)}><PanelRight /></Button>
            <Button variant="ghost" size="icon"><MoreVertical /></Button>
          </div>
        </div>

        <ScrollArea className="min-h-0 flex-1 bg-muted/20">
          <div className="flex flex-col gap-3 p-4">
            <div className="mx-auto rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">Today</div>
            {msgs.map((m) => {
              const mine = m.from !== "fan"
              return (
                <div key={m.id} className={cn("flex max-w-[75%] flex-col gap-1", mine ? "ml-auto items-end" : "items-start")}>
                  {m.text && (
                    <div className={cn("rounded-2xl px-3.5 py-2 text-sm", mine ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm bg-background border",
                      m.from === "bot" && "border border-brand/30 bg-brand/10 text-foreground")}>
                      {m.text}
                    </div>
                  )}
                  {m.ppv && (
                    <div className="flex w-60 items-center gap-3 rounded-xl border bg-background p-2">
                      <div className="flex size-12 items-center justify-center rounded-md bg-gradient-to-br from-[#dccbc1] to-[#cdb4a8]">
                        {!m.ppv.unlocked && <Lock className="size-4 text-white" />}
                      </div>
                      <div className="text-xs">
                        <div className="font-medium">{m.ppv.title}</div>
                        <div className={m.ppv.unlocked ? "text-money" : "text-muted-foreground"}>${m.ppv.price} · {m.ppv.unlocked ? "Unlocked" : "Pending"}</div>
                      </div>
                    </div>
                  )}
                  <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                    {m.from === "bot" && <><Bot className="size-3" /> Bot ·</>}{m.time}
                  </span>
                </div>
              )
            })}
            <div ref={endRef} />
          </div>
        </ScrollArea>

        {/* Composer */}
        <div className="relative border-t p-3">
          {scriptMatches.length > 0 && (
            <div className="absolute right-3 bottom-full left-3 mb-2 overflow-hidden rounded-lg border bg-popover shadow-lg">
              {scriptMatches.map((s) => (
                <button key={s.id} className="flex w-full items-start gap-3 px-3 py-2 text-left text-sm hover:bg-muted"
                  onClick={() => { setText(s.body); if (s.price) setPrice(String(s.price)) }}>
                  <code className="text-xs font-semibold">{s.shortcut}</code>
                  <span className="flex-1 truncate text-muted-foreground">{s.body}</span>
                  <Badge variant="outline">{s.category}</Badge>
                </button>
              ))}
            </div>
          )}
          {attached && (
            <div className="mb-2 flex items-center gap-3 rounded-lg border bg-muted/40 p-2 text-sm">
              <div className="size-9 rounded bg-gradient-to-br from-[#dccbc1] to-[#cdb4a8]" />
              <span className="flex-1 font-medium">{attached.title}</span>
              <div className="flex items-center gap-1">
                <DollarSign className="size-4 text-muted-foreground" />
                <Input className="h-8 w-20" placeholder={String(attached.price)} value={price} onChange={(e) => setPrice(e.target.value)} />
              </div>
              <Button size="sm" variant="ghost" onClick={() => setAttached(null)}>Remove</Button>
            </div>
          )}
          <Textarea
            placeholder="Type a message… use / for scripts"
            className="min-h-16 resize-none"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send() } }}
          />
          <div className="mt-2 flex items-center gap-1">
            <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon" onClick={() => setText(text + "😘")}><Smile /></Button></TooltipTrigger><TooltipContent>Emoji</TooltipContent></Tooltip>
            <VaultPicker fanOwned={active.id === "t1"} onPick={(v) => setAttached(v)} />
            <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon"><Paperclip /></Button></TooltipTrigger><TooltipContent>Upload</TooltipContent></Tooltip>
            <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon" onClick={() => setText("/")}><Sparkles /></Button></TooltipTrigger><TooltipContent>Scripts</TooltipContent></Tooltip>
            <span className="ml-2 hidden text-xs text-muted-foreground md:inline">Enter to send · Shift+Enter for new line</span>
            <Button className="ml-auto bg-brand text-brand-foreground hover:bg-brand/90" onClick={send}><Send /> {attached ? "Send PPV" : "Send"}</Button>
          </div>
        </div>
      </div>

      {/* Fan sidebar */}
      {showFan && (
        <FanPanel
          conv={active}
          tags={tagsByThread[activeId] ?? []}
          onAddTag={(tag) => setTagsByThread((prev) => ({ ...prev, [activeId]: [...(prev[activeId] ?? []), tag] }))}
          notes={notesByThread[activeId] ?? []}
          onAddNote={(body) => setNotesByThread((prev) => ({ ...prev, [activeId]: [{ body, author: "You", time: "just now" }, ...(prev[activeId] ?? [])] }))}
        />
      )}
    </div>
  )
}

function VaultPicker({ onPick, fanOwned }: { onPick: (v: (typeof vault)[number]) => void; fanOwned: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild><Button variant="ghost" size="icon"><ImageIcon /></Button></SheetTrigger>
      <SheetContent className="sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Attach from Vault</SheetTitle>
          <SheetDescription>Media this fan already owns is flagged.</SheetDescription>
        </SheetHeader>
        <div className="grid grid-cols-2 gap-3 overflow-y-auto px-4 pb-4">
          {vault.map((v, i) => {
            const owned = fanOwned && v.owned
            return (
              <button key={v.id} disabled={owned} onClick={() => { onPick(v); setOpen(false) }}
                className={cn("overflow-hidden rounded-lg border text-left transition hover:ring-2 hover:ring-ring", owned && "opacity-50 hover:ring-0")}>
                <div className={cn("relative flex aspect-square items-center justify-center bg-gradient-to-br", gradients[i % gradients.length])}>
                  <Badge variant="secondary" className="absolute top-2 left-2 text-[10px]">{v.type === "video" ? "Video" : `${v.count} pics`}</Badge>
                  {owned && <Badge className="absolute top-2 right-2 bg-emerald-600 text-[10px]"><Check /> Owned</Badge>}
                </div>
                <div className="p-2 text-xs">
                  <div className="font-medium">{v.title}</div>
                  <div className="text-muted-foreground">${v.price} · {v.conv}% conv.</div>
                </div>
              </button>
            )
          })}
        </div>
      </SheetContent>
    </Sheet>
  )
}

export const gradients = ["from-[#dccbc1] to-[#cdb4a8]", "from-[#c8d0da] to-[#b3bfcc]", "from-[#cdd7c8] to-[#b8c6b1]", "from-[#d9c8d0] to-[#c7b0bb]", "from-[#e2d8c5] to-[#d1c3a9]", "from-[#c6d5d7] to-[#adc2c5]"]

function FanPanel({
  conv,
  tags,
  onAddTag,
  notes,
  onAddNote,
}: {
  conv: (typeof conversations)[number]
  tags: string[]
  onAddTag: (tag: string) => void
  notes: Note[]
  onAddNote: (body: string) => void
}) {
  const [addingTag, setAddingTag] = useState(false)
  const [newTag, setNewTag] = useState("")
  const [noteDraft, setNoteDraft] = useState("")

  // Demo profile: mike_88 has full history; other fans get figures derived from their spend.
  const isMike = conv.id === "t1"
  const purchases = isMike
    ? [{ title: "Sunset Set", price: 25, date: "Today" }, { title: "Shower Video", price: 40, date: "Nov 20" }, { title: "Birthday Tip", price: 100, date: "Nov 14" }]
    : conv.spend > 0 ? [{ title: "Earlier purchases", price: conv.spend, date: "All time" }] : []
  const stats = isMike
    ? [["Lifetime", usd(conv.spend)], ["Top purchase", "$100"], ["PPV unlocks", "14"], ["Tips", "$420"]]
    : [["Lifetime", usd(conv.spend)], ["Top purchase", conv.spend ? usd(Math.min(conv.spend, 50)) : "—"], ["PPV unlocks", String(Math.round(conv.spend / 40))], ["Tips", usd(Math.round(conv.spend * 0.2))]]

  function submitTag() {
    const clean = newTag.trim()
    if (clean && !tags.includes(clean)) onAddTag(clean)
    setNewTag("")
    setAddingTag(false)
  }

  function submitNote() {
    const clean = noteDraft.trim()
    if (!clean) return
    onAddNote(clean)
    setNoteDraft("")
    toast("Team note saved")
  }

  return (
    <aside className="hidden w-80 shrink-0 flex-col border-l xl:flex">
      <div className="flex h-14 items-center border-b px-4 font-semibold">Fan profile</div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-5 p-4">
          <div className="flex flex-col items-center gap-2 text-center">
            <Avatar className="size-16"><AvatarFallback className="text-lg">{initials(conv.fan)}</AvatarFallback></Avatar>
            <div className="font-semibold">{conv.fan}</div>
            <div className="flex flex-wrap justify-center gap-1">
              {tags.map((t) => <Badge key={t} variant={t === "Whale" ? "default" : "secondary"}>{t}</Badge>)}
              {addingTag ? (
                <Input
                  autoFocus
                  placeholder="Tag…"
                  className="h-6 w-24 text-xs"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  onBlur={submitTag}
                  onKeyDown={(e) => { if (e.key === "Enter") submitTag(); if (e.key === "Escape") setAddingTag(false) }}
                />
              ) : (
                <Badge variant="outline" className="cursor-pointer" onClick={() => setAddingTag(true)}>+ Tag</Badge>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {stats.map(([l, v]) => (
              <div key={l} className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">{l}</div>
                <div className="font-data font-medium">{v}</div>
              </div>
            ))}
          </div>
          <div className="rounded-lg border p-3 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Subscription</span><Badge variant="secondary" className="bg-emerald-500/10 text-emerald-700">Active</Badge></div>
            <div className="mt-2 flex justify-between"><span className="text-muted-foreground">Renews</span><span>Dec 3 · auto-renew on</span></div>
            <div className="mt-2 flex justify-between"><span className="text-muted-foreground">Subscribed</span><span>7 months</span></div>
          </div>
          <Separator />
          <div>
            <div className="mb-2 text-sm font-medium">Purchase history</div>
            <div className="space-y-2">
              {purchases.map((p) => (
                <div key={p.title} className="flex items-center justify-between text-sm">
                  <span>{p.title}</span><span className="text-muted-foreground">{p.date} · <span className="font-medium text-foreground">${p.price}</span></span>
                </div>
              ))}
              {isMike && (
                <div className="flex items-center justify-between text-sm text-muted-foreground">
                  <span className="line-through">Gym Session</span><span>Ignored · $35</span>
                </div>
              )}
              {purchases.length === 0 && <p className="text-sm text-muted-foreground">No purchases yet.</p>}
            </div>
          </div>
          <Separator />
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-sm font-medium"><StickyNote className="size-4" /> Team notes</div>
            {notes.length > 0 ? (
              <div className="mb-2 space-y-2">
                {notes.map((n, i) => (
                  <div key={i} className="rounded-lg bg-amber-500/10 p-3 text-sm">
                    {n.body}
                    <div className="mt-1 text-xs text-muted-foreground">{n.author} · {n.time}</div>
                  </div>
                ))}
              </div>
            ) : <p className="mb-2 text-sm text-muted-foreground">No notes yet.</p>}
            <Textarea
              key={conv.id}
              placeholder="Add a note for the team… (Ctrl+Enter to save)"
              className="min-h-16"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submitNote() } }}
            />
            {noteDraft.trim() && (
              <Button size="sm" variant="secondary" className="mt-2 h-7 text-xs" onClick={submitNote}>Save note</Button>
            )}
          </div>
        </div>
      </ScrollArea>
    </aside>
  )
}
