"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { AlertTriangle, ArrowLeft, Bot, Image as ImageIcon, Loader2, PanelRight, Search, Send, Smile, Sparkles, StickyNote } from "lucide-react"
import { toast } from "sonner"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useWorkspace } from "@/components/workspace-provider"

// Pause the bot for one fan (Ryan, 2026-11-27): until resumed, or for a set time. Synced with OmniOFM Chatbot.
const PAUSE_OPTIONS = [
  { value: "hold", label: "Take over · pause until I resume", minutes: 0, short: "" },
  { value: "30", label: "Pause 30 minutes", minutes: 30, short: "30 minutes" },
  { value: "60", label: "Pause 1 hour", minutes: 60, short: "1 hour" },
  { value: "240", label: "Pause 4 hours", minutes: 240, short: "4 hours" },
]
import { api } from "@/lib/api"
import { initials } from "@/lib/mock"
import { cn } from "@/lib/utils"

type Conv = {
  id: string; creatorId: string; creatorName: string; platform: string; fanHandle: string; fanName: string; fanAvatarUrl: string
  lastMessage: string; lastMessageAt: string | null; lastSender: string; unread: number; needsHuman: boolean
  automationPaused: boolean; pauseReason: string; pausedUntil?: string | null; totalSpendCents: number; tags: string[]; notes: string
}
type Msg = {
  id: string; sender: string; sentByName: string; text: string; tipCents: number; priceCents: number; vaultTitle: string
  mediaCount: number; mediaType: string; gifUrl: string; unlocked: boolean; createdAt: string
}
type MediaItem = { id: string; type: string; thumb: string; main: string }

// Loads fresh Fanvue links for one message's photos/videos (links expire, so they are fetched on view).
function MessageMedia({ path, count, onOpenImage }: { path: string; count: number; onOpenImage: (url: string) => void }) {
  const [items, setItems] = useState<MediaItem[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    api<{ items: MediaItem[] }>(path).then((r) => setItems(r.items)).catch(() => setFailed(true))
  }, [path])
  if (failed) return <div className="rounded-xl border bg-muted px-3 py-2 text-xs text-muted-foreground">{count} media file{count === 1 ? "" : "s"} (could not load)</div>
  if (!items) return <div className="flex h-32 w-40 items-center justify-center rounded-xl bg-muted"><Loader2 className="size-4 animate-spin text-muted-foreground" /></div>
  return (
    <div className={cn("grid gap-1", items.length > 1 && "grid-cols-2")}>
      {items.map((it) =>
        it.type === "video" && it.main ? (
          <video key={it.id} src={it.main} poster={it.thumb || undefined} controls preload="none" className="max-h-64 rounded-xl bg-black" />
        ) : it.main || it.thumb ? (
          <button key={it.id} type="button" onClick={() => onOpenImage(it.main || it.thumb)} className="cursor-zoom-in text-left">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={it.thumb || it.main} alt="" loading="lazy" className="max-h-64 rounded-xl object-cover" />
          </button>
        ) : (
          <div key={it.id} className="flex h-24 w-32 items-center justify-center rounded-xl bg-muted text-xs text-muted-foreground">Locked media</div>
        ),
      )}
    </div>
  )
}
type Script = { id: string; shortcut: string; category: string; body: string; priceCents: number }
type Creator = { id: string; displayName: string; handle: string }

const money = (cents: number) => "$" + (cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })
const fanLabel = (c: Conv) => c.fanName || c.fanHandle || "Fan"

function ago(iso: string | null) {
  if (!iso) return ""
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return "now"
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86400)}d`
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })

export function LiveInbox() {
  const { workspace } = useWorkspace()
  const base = `/w/${workspace.slug}`
  const [tab, setTab] = useState("all")
  const [q, setQ] = useState("")
  const [creator, setCreator] = useState("all")
  const [creators, setCreators] = useState<Creator[]>([])
  const [scripts, setScripts] = useState<Script[]>([])
  const [list, setList] = useState<Conv[] | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [active, setActive] = useState<Conv | null>(null)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [warning, setWarning] = useState("")
  const [loadingChat, setLoadingChat] = useState(false)
  const [text, setText] = useState("")
  const [sending, setSending] = useState(false)
  const [mobileChat, setMobileChat] = useState(false)
  const [showFan, setShowFan] = useState(true)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const activeRef = useRef<string | null>(null)
  activeRef.current = activeId

  useEffect(() => {
    api<{ creators: Creator[] }>(`${base}/creators`).then((d) => setCreators(d.creators)).catch(() => {})
    api<{ scripts: Script[] }>(`${base}/scripts`).then((d) => setScripts(d.scripts)).catch(() => {})
  }, [base])

  const loadList = useCallback(() => {
    const p = new URLSearchParams({ filter: tab })
    if (q.trim()) p.set("q", q.trim())
    if (creator !== "all") p.set("creator", creator)
    api<{ conversations: Conv[] }>(`${base}/conversations?${p}`)
      .then((d) => setList(d.conversations))
      .catch((e) => toast.error(e.message))
  }, [base, tab, q, creator])

  useEffect(() => {
    const t = setTimeout(loadList, q ? 250 : 0)
    return () => clearTimeout(t)
  }, [loadList, q])

  const loadChat = useCallback((id: string, quiet = false) => {
    if (!quiet) setLoadingChat(true)
    api<{ conversation: Conv; messages: Msg[]; syncWarning?: string }>(`${base}/conversations/${id}`)
      .then((d) => {
        if (activeRef.current !== id) return
        setActive(d.conversation)
        setMsgs(d.messages)
        setWarning(d.syncWarning ?? "")
      })
      .catch((e) => toast.error(e.message))
      .finally(() => setLoadingChat(false))
  }, [base])

  // Live updates: refetch list, and the open chat if it changed.
  useEffect(() => {
    const es = new EventSource(`/api/crm${base}/stream`)
    es.onmessage = (e) => {
      try {
        const ev = JSON.parse(e.data) as { type: string; id: string }
        loadList()
        if (ev.id && ev.id === activeRef.current) loadChat(ev.id, true)
      } catch {}
    }
    return () => es.close()
  }, [base, loadList, loadChat])

  // Like the Chatbot: refresh the open chat from Fanvue every 4s while the tab is visible.
  useEffect(() => {
    if (!activeId) return
    const t = setInterval(() => { if (!document.hidden) loadChat(activeId, true) }, 4000)
    return () => clearInterval(t)
  }, [activeId, loadChat])

  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }) }, [activeId, msgs.length])

  function open(id: string, showOnMobile = true) {
    setActiveId(id)
    setActive(list?.find((c) => c.id === id) ?? null)
    setMsgs([])
    setText("")
    if (showOnMobile) setMobileChat(true)
    setList((l) => l?.map((c) => (c.id === id ? { ...c, unread: 0 } : c)) ?? l)
    loadChat(id)
  }

  // Open the first (most recent) conversation by default once the list loads.
  useEffect(() => {
    if (!activeId && list && list.length > 0) open(list[0].id, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, activeId])

  async function patch(body: Record<string, unknown>, ok?: string) {
    if (!active) return
    try {
      const r = await api<{ warning?: string }>(`${base}/conversations/${active.id}`, { method: "PATCH", body })
      if (r?.warning) toast.warning(r.warning)
      else if (ok) toast(ok)
      loadChat(active.id, true)
      loadList()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save")
    }
  }

  async function send(vaultAssetId?: string) {
    if (!active || (!text.trim() && !vaultAssetId) || sending) return
    setSending(true)
    try {
      await api(`${base}/conversations/${active.id}/messages`, { method: "POST", body: { text: text.trim() || "PPV", ...(vaultAssetId ? { vaultAssetId } : {}) } })
      setText("")
      loadChat(active.id, true)
      loadList()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Message not sent")
    } finally {
      setSending(false)
    }
  }

  const scriptMatches = text.startsWith("/") ? scripts.filter((s) => s.shortcut.startsWith(text.split(" ")[0])) : []
  const totalUnread = (list ?? []).reduce((s, c) => s + c.unread, 0)

  return (
    <div className="flex h-svh min-w-0">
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
            <Input placeholder="Search fans or messages" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Select value={creator} onValueChange={setCreator}>
            <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All creators</SelectItem>
              {creators.map((c) => <SelectItem key={c.id} value={c.id}>{c.displayName || c.handle}</SelectItem>)}
            </SelectContent>
          </Select>
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="grid w-full grid-cols-4 text-xs">
              <TabsTrigger value="all" className="text-xs">All</TabsTrigger>
              <TabsTrigger value="unread" className="text-xs">Unread</TabsTrigger>
              <TabsTrigger value="human" className="text-xs">Human</TabsTrigger>
              <TabsTrigger value="whales" className="text-xs">Whales</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <ScrollArea className="min-h-0 flex-1">
          {list === null && <Loader2 className="mx-auto my-8 size-5 animate-spin text-muted-foreground" />}
          {list?.length === 0 && (
            <div className="space-y-2 p-6 text-center text-sm text-muted-foreground">
              {tab === "all" && !q && creator === "all" ? (
                <>
                  <p>No conversations yet.</p>
                  <p>Connect Fanvue on the <Link href={`/crm/${workspace.slug}/connections`} className="font-medium text-foreground underline">Connections</Link> page to sync your chats.</p>
                </>
              ) : <p>No conversations match.</p>}
            </div>
          )}
          {list?.map((c) => (
            <button key={c.id} onClick={() => open(c.id)}
              className={cn("flex w-full gap-3 border-b px-3 py-3 text-left transition hover:bg-muted/50", c.id === activeId && "bg-muted")}>
              <Avatar>
                {c.fanAvatarUrl && <AvatarImage src={c.fanAvatarUrl} alt="" />}
                <AvatarFallback>{initials(fanLabel(c))}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between">
                  <span className={cn("truncate text-sm", c.unread > 0 ? "font-semibold" : "font-medium")}>{fanLabel(c)}</span>
                  <span className="text-xs text-muted-foreground">{ago(c.lastMessageAt)}</span>
                </div>
                <p className="truncate text-xs text-muted-foreground">{c.lastMessage || <span className="italic">No messages yet</span>}</p>
                <div className="mt-1 flex items-center gap-1.5">
                  <span className="truncate text-[11px] text-muted-foreground">{c.creatorName.split(" ")[0]}</span>
                  {c.totalSpendCents > 0 && <span className="text-[11px] font-medium text-money">{money(c.totalSpendCents)}</span>}
                  {(c.needsHuman || c.automationPaused) && <Badge variant="destructive" className="h-4 px-1 text-[10px]">Human</Badge>}
                  {c.unread > 0 && <span className="ml-auto flex size-5 items-center justify-center rounded-full bg-brand font-data text-[10px] text-brand-foreground">{c.unread}</span>}
                </div>
              </div>
            </button>
          ))}
        </ScrollArea>
      </div>

      {/* Chat */}
      <div className={cn("min-w-0 flex-1 flex-col md:flex", mobileChat ? "flex" : "hidden")}>
        {!active ? (
          <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">Select a conversation</div>
        ) : (
          <>
            <div className="flex h-14 items-center gap-3 border-b px-3 md:px-4">
              <Button variant="ghost" size="icon" className="size-8 md:hidden" onClick={() => setMobileChat(false)}><ArrowLeft /></Button>
              <Avatar className="size-8">
                {active.fanAvatarUrl && <AvatarImage src={active.fanAvatarUrl} alt="" />}
                <AvatarFallback>{initials(fanLabel(active))}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-medium">{fanLabel(active)} <Badge variant="outline" className="capitalize">{active.platform}</Badge></div>
                <div className="truncate text-xs text-muted-foreground">Chatting as {active.creatorName}{active.fanHandle && ` · @${active.fanHandle}`}</div>
              </div>
              <div className="ml-auto flex items-center gap-2">
                {active.automationPaused && (
                  <Badge variant="secondary" className="hidden bg-amber-500/10 text-[11px] text-amber-700 sm:inline-flex dark:text-amber-300">
                    {active.pausedUntil ? `Bot paused until ${new Date(active.pausedUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "Bot paused"}
                    {active.pauseReason && ` · ${active.pauseReason}`}
                  </Badge>
                )}
                <Select value="" onValueChange={(v) => {
                  const o = PAUSE_OPTIONS.find((x) => x.value === v)
                  if (v === "resume") patch({ automationPaused: false }, "Bot resumed for this chat")
                  else if (o) patch({ automationPaused: true, pauseMinutes: o.minutes }, `Bot paused ${o.minutes ? `for ${o.short}` : "until you resume it"}`)
                }}>
                  <SelectTrigger size="sm" className="gap-1.5" aria-label="Bot control">
                    <Bot className="size-4" />
                    <SelectValue placeholder={active.automationPaused ? (active.needsHuman ? "Take over" : "Bot paused") : "Bot on"} />
                  </SelectTrigger>
                  <SelectContent align="end">
                    {PAUSE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                    {active.automationPaused && <SelectItem value="resume">Resume bot</SelectItem>}
                  </SelectContent>
                </Select>
                <Button variant="ghost" size="icon" className="hidden xl:inline-flex" onClick={() => setShowFan(!showFan)}><PanelRight /></Button>
              </div>
            </div>

            {warning && (
              <div className="flex items-center gap-2 border-b bg-amber-500/10 px-4 py-2 text-xs text-amber-700 dark:text-amber-300">
                <AlertTriangle className="size-3.5" /> {warning}
              </div>
            )}

            <ScrollArea className="min-h-0 flex-1 bg-muted/20">
              <div className="flex flex-col gap-3 p-4">
                {loadingChat && msgs.length === 0 && <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />}
                {!loadingChat && msgs.length === 0 && <p className="text-center text-sm text-muted-foreground">No messages yet.</p>}
                {msgs.map((m) => {
                  const mine = m.sender !== "fan"
                  return (
                    <div key={m.id} className={cn("flex max-w-[75%] flex-col gap-1", mine ? "ml-auto items-end" : "items-start")}>
                      {m.mediaCount > 0 && activeId && <MessageMedia path={`${base}/conversations/${activeId}/messages/${m.id}/media`} count={m.mediaCount} onOpenImage={setPreviewUrl} />}
                      {m.gifUrl && (
                        <button type="button" onClick={() => setPreviewUrl(m.gifUrl)} className="cursor-zoom-in text-left">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={m.gifUrl} alt="GIF" loading="lazy" className="max-h-48 rounded-xl" />
                        </button>
                      )}
                      {m.text && (
                        <div className={cn("whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm",
                          mine ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm border bg-background",
                          m.sender === "bot" && "border border-brand/30 bg-brand/10 text-foreground")}>
                          {m.text}
                        </div>
                      )}
                      {m.priceCents > 0 && (
                        <Badge variant="outline" className={cn("text-xs", m.unlocked ? "border-emerald-500/40 text-emerald-700" : "text-muted-foreground")}>
                          Pay-to-view {money(m.priceCents)} · {m.unlocked ? "Unlocked" : "Not unlocked"}
                        </Badge>
                      )}
                      {m.tipCents > 0 && <span className="text-xs font-medium text-money">Tipped {money(m.tipCents)}</span>}
                      <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        {m.sender === "bot" && <><Bot className="size-3" /> Bot ·</>}
                        {m.sender === "chatter" && m.sentByName && <>{m.sentByName} ·</>}
                        {clock(m.createdAt)}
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
                    <button key={s.id} className="flex w-full items-start gap-3 px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => setText(s.body)}>
                      <code className="text-xs font-semibold">{s.shortcut}</code>
                      <span className="flex-1 truncate text-muted-foreground">{s.body}</span>
                      {s.category && <Badge variant="outline">{s.category}</Badge>}
                    </button>
                  ))}
                </div>
              )}
              <Textarea
                placeholder="Type a message… use / for scripts"
                className="min-h-16 resize-none"
                maxLength={4000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send() } }}
              />
              <div className="mt-2 flex items-center gap-1">
                <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon" onClick={() => setText(text + "😘")}><Smile /></Button></TooltipTrigger><TooltipContent>Emoji</TooltipContent></Tooltip>
                <Tooltip><TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" onClick={() => send("vault")}><ImageIcon /></Button>
                </TooltipTrigger><TooltipContent>Attach from Vault (PPV)</TooltipContent></Tooltip>
                <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon" onClick={() => setText("/")}><Sparkles /></Button></TooltipTrigger><TooltipContent>Scripts</TooltipContent></Tooltip>
                <span className="ml-2 hidden text-xs text-muted-foreground md:inline">Enter to send · Shift+Enter for new line</span>
                <Button className="ml-auto bg-brand text-brand-foreground hover:bg-brand/90" onClick={() => send()} disabled={sending || !text.trim()}>
                  {sending ? <Loader2 className="animate-spin" /> : <Send />} Send
                </Button>
              </div>
            </div>
          </>
        )}
      </div>

      {showFan && active && <FanPanel key={active.id} conv={active} onPatch={patch} />}

      <Dialog open={!!previewUrl} onOpenChange={(open) => { if (!open) setPreviewUrl(null) }}>
        <DialogContent className="max-w-4xl overflow-hidden bg-background p-2 sm:max-w-4xl">
          <DialogTitle className="sr-only">Image preview</DialogTitle>
          {previewUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewUrl} alt="Full size preview" className="mx-auto max-h-[85vh] w-auto rounded-md object-contain" />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function FanPanel({ conv, onPatch }: { conv: Conv; onPatch: (body: Record<string, unknown>, ok?: string) => void }) {
  const [addingTag, setAddingTag] = useState(false)
  const [newTag, setNewTag] = useState("")
  const [notes, setNotes] = useState(conv.notes)

  function submitTag() {
    const clean = newTag.trim()
    if (clean && !conv.tags.includes(clean)) onPatch({ tags: [...conv.tags, clean] })
    setNewTag("")
    setAddingTag(false)
  }

  return (
    <aside className="hidden w-80 shrink-0 flex-col border-l xl:flex">
      <div className="flex h-14 items-center border-b px-4 font-semibold">Fan profile</div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-5 p-4">
          <div className="flex flex-col items-center gap-2 text-center">
            <Avatar className="size-16">
              {conv.fanAvatarUrl && <AvatarImage src={conv.fanAvatarUrl} alt="" />}
              <AvatarFallback className="text-lg">{initials(fanLabel(conv))}</AvatarFallback>
            </Avatar>
            <div className="font-semibold">{fanLabel(conv)}</div>
            {conv.fanHandle && <div className="text-xs text-muted-foreground">@{conv.fanHandle}</div>}
            <div className="flex flex-wrap justify-center gap-1">
              {conv.tags.map((t) => (
                <Badge key={t} variant="secondary" className="cursor-pointer" title="Click to remove"
                  onClick={() => onPatch({ tags: conv.tags.filter((x) => x !== t) })}>{t} ×</Badge>
              ))}
              {addingTag ? (
                <Input autoFocus placeholder="Tag…" className="h-6 w-24 text-xs" maxLength={30} value={newTag}
                  onChange={(e) => setNewTag(e.target.value)} onBlur={submitTag}
                  onKeyDown={(e) => { if (e.key === "Enter") submitTag(); if (e.key === "Escape") setAddingTag(false) }} />
              ) : (
                <Badge variant="outline" className="cursor-pointer" onClick={() => setAddingTag(true)}>+ Tag</Badge>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">Lifetime spend</div>
              <div className="font-data font-medium">{money(conv.totalSpendCents)}</div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">Bot</div>
              <div className="text-sm font-medium">{conv.automationPaused ? "Paused" : "Active"}</div>
            </div>
          </div>
          {conv.automationPaused && conv.pauseReason && (
            <p className="text-xs text-muted-foreground">Paused because: {conv.pauseReason}</p>
          )}
          <Separator />
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-sm font-medium"><StickyNote className="size-4" /> Team notes</div>
            <Textarea placeholder="Notes for the team about this fan…" className="min-h-24" maxLength={5000}
              value={notes} onChange={(e) => setNotes(e.target.value)} />
            {notes !== conv.notes && (
              <Button size="sm" variant="secondary" className="mt-2 h-7 text-xs" onClick={() => onPatch({ notes }, "Notes saved")}>Save notes</Button>
            )}
          </div>
        </div>
      </ScrollArea>
    </aside>
  )
}
