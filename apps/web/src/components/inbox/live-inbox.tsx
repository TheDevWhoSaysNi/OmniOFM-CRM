"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { AlertTriangle, ArrowDownUp, Bell, BellOff, Bot, Cake, CheckCheck, ChevronDown, Copy, DollarSign, FileText, Image as ImageIcon, Languages, Lightbulb, Loader2, MessageSquare, Mic, PanelLeftClose, PanelLeftOpen, PanelRight, Paperclip, Reply, ScanEye, ShieldAlert, SlidersHorizontal, Square, UserRound, Search, Send, Smile, Sparkles, Star, StickyNote, Tag, X } from "lucide-react"
import { toast } from "sonner"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useWorkspace } from "@/components/workspace-provider"
import { useSearchParams } from "next/navigation"
import { CreatorRail } from "@/components/inbox/creator-rail"
import { SplitInbox } from "@/components/inbox/split-inbox"
import { NotificationBell } from "@/components/notification-bell"
import { FanSummaryBar, SpenderInsights, type FanInsights } from "@/components/inbox/spender-insights"
import { LastSpendPill, SpendRing, SubscribedPill } from "@/components/inbox/conv-badges"

type Ladder = { lastBoughtCents: number; nextCents: number; boughtCount: number }
type PanelTab = "insights" | "sales" | "notes"
type ListTab = "messages" | "notifications"
type PanelWidth = "narrow" | "default" | "wide"
type InboxLayout = {
  showList: boolean
  showFan: boolean
  showCreatorRail: boolean
  infoClosed: boolean
  tab: string
  listTab: ListTab
  sort: string
  smartList: string
  panelTab: PanelTab
  openTabs: string[]
  activeId: string | null
  density: "compact" | "comfortable"
  fontSize: "sm" | "md" | "lg"
  timestamps: "always" | "hover"
  listWidth: PanelWidth
  fanWidth: PanelWidth
  showQuickEmoji: boolean
  sendOnEnter: boolean
  autoFocusComposer: boolean
  showOpenTabs: boolean
  showHeaderMeta: boolean
  showListMeta: boolean
  soundEnabled: boolean
  guardEnabled: boolean
  guardBlock: boolean
}
const layoutKey = (slug: string, userId: string) => `omni:inbox-layout:${slug}:${userId}`
const DEFAULT_LAYOUT: InboxLayout = {
  showList: true,
  showFan: true,
  showCreatorRail: true,
  infoClosed: true,
  tab: "all",
  listTab: "messages",
  sort: "newest",
  smartList: "all",
  panelTab: "insights",
  openTabs: [],
  activeId: null,
  density: "comfortable",
  fontSize: "md",
  timestamps: "always",
  listWidth: "default",
  fanWidth: "default",
  showQuickEmoji: true,
  sendOnEnter: true,
  autoFocusComposer: false,
  showOpenTabs: true,
  showHeaderMeta: true,
  showListMeta: true,
  soundEnabled: false,
  guardEnabled: true,
  guardBlock: false,
}

const GUARD_WORDS = [
  "cashapp", "cash app", "venmo", "paypal", "zelle", "telegram", "whatsapp",
  "snapchat", "kik", "meet up", "meetup", "escort", "underage", "minor",
]

function findGuardHits(text: string): string[] {
  if (!text.trim()) return []
  const lower = text.toLowerCase()
  return GUARD_WORDS.filter((w) => new RegExp(`\\b${w.replace(/\s+/g, "\\s+")}\\b`, "i").test(lower))
}

const isWidth = (v: unknown): v is PanelWidth => v === "narrow" || v === "default" || v === "wide"

function readInboxLayout(slug: string, userId: string): InboxLayout {
  if (typeof window === "undefined") return DEFAULT_LAYOUT
  try {
    const raw = window.localStorage.getItem(layoutKey(slug, userId))
    if (!raw) return DEFAULT_LAYOUT
    const p = JSON.parse(raw) as Partial<InboxLayout>
    return {
      showList: typeof p.showList === "boolean" ? p.showList : DEFAULT_LAYOUT.showList,
      showFan: typeof p.showFan === "boolean" ? p.showFan : DEFAULT_LAYOUT.showFan,
      showCreatorRail: typeof p.showCreatorRail === "boolean" ? p.showCreatorRail : DEFAULT_LAYOUT.showCreatorRail,
      infoClosed: typeof p.infoClosed === "boolean" ? p.infoClosed : DEFAULT_LAYOUT.infoClosed,
      tab: typeof p.tab === "string" ? p.tab : DEFAULT_LAYOUT.tab,
      listTab: p.listTab === "messages" || p.listTab === "notifications" ? p.listTab : DEFAULT_LAYOUT.listTab,
      sort: typeof p.sort === "string" ? p.sort : DEFAULT_LAYOUT.sort,
      smartList: typeof p.smartList === "string" ? p.smartList : DEFAULT_LAYOUT.smartList,
      panelTab: p.panelTab === "insights" || p.panelTab === "sales" || p.panelTab === "notes" ? p.panelTab : DEFAULT_LAYOUT.panelTab,
      openTabs: Array.isArray(p.openTabs) ? p.openTabs.filter((x): x is string => typeof x === "string").slice(-8) : DEFAULT_LAYOUT.openTabs,
      activeId: typeof p.activeId === "string" ? p.activeId : DEFAULT_LAYOUT.activeId,
      density: p.density === "compact" || p.density === "comfortable" ? p.density : DEFAULT_LAYOUT.density,
      fontSize: p.fontSize === "sm" || p.fontSize === "md" || p.fontSize === "lg" ? p.fontSize : DEFAULT_LAYOUT.fontSize,
      timestamps: p.timestamps === "always" || p.timestamps === "hover" ? p.timestamps : DEFAULT_LAYOUT.timestamps,
      listWidth: isWidth(p.listWidth) ? p.listWidth : DEFAULT_LAYOUT.listWidth,
      fanWidth: isWidth(p.fanWidth) ? p.fanWidth : DEFAULT_LAYOUT.fanWidth,
      showQuickEmoji: typeof p.showQuickEmoji === "boolean" ? p.showQuickEmoji : DEFAULT_LAYOUT.showQuickEmoji,
      sendOnEnter: typeof p.sendOnEnter === "boolean" ? p.sendOnEnter : DEFAULT_LAYOUT.sendOnEnter,
      autoFocusComposer: typeof p.autoFocusComposer === "boolean" ? p.autoFocusComposer : DEFAULT_LAYOUT.autoFocusComposer,
      showOpenTabs: typeof p.showOpenTabs === "boolean" ? p.showOpenTabs : DEFAULT_LAYOUT.showOpenTabs,
      showHeaderMeta: typeof p.showHeaderMeta === "boolean" ? p.showHeaderMeta : DEFAULT_LAYOUT.showHeaderMeta,
      showListMeta: typeof p.showListMeta === "boolean" ? p.showListMeta : DEFAULT_LAYOUT.showListMeta,
      soundEnabled: typeof p.soundEnabled === "boolean" ? p.soundEnabled : DEFAULT_LAYOUT.soundEnabled,
      guardEnabled: typeof p.guardEnabled === "boolean" ? p.guardEnabled : DEFAULT_LAYOUT.guardEnabled,
      guardBlock: typeof p.guardBlock === "boolean" ? p.guardBlock : DEFAULT_LAYOUT.guardBlock,
    }
  } catch {
    return DEFAULT_LAYOUT
  }
}

function playChime() {
  if (typeof window === "undefined") return
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = "sine"
    osc.frequency.setValueAtTime(660, ctx.currentTime)
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08)
    gain.gain.setValueAtTime(0.06, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.19)
    setTimeout(() => void ctx.close().catch(() => {}), 300)
  } catch {}
}
type VaultAsset = { id: string; creatorId: string | null; title: string; mediaType: string; priceCents: number; url: string; tags: string[]; fv?: boolean }
type GifItem = { id: string; format: "GIF" | "WEBP"; title?: string; url: string; width: number; height: number }
type Lawn = { location: string; age: string; work: string; name: string; birthday?: string; country?: string; tz?: string }
// Ryan's fan types and behavior tags (2026-11-28). Whale and Ghost are also added automatically.
// Grouped + searchable (same idea as the Chatbot). [emoji, search words]
const EMOJI_GROUPS: { label: string; items: [string, string][] }[] = [
  { label: "Popular", items: [["😍","heart eyes love"],["😘","kiss blow"],["🥰","hearts smiling"],["🔥","fire hot"],["❤️","red heart love"],["💕","two hearts"],["😉","wink"],["😏","smirk"],["😈","devil naughty"],["💋","lips kiss"],["🥵","hot sweating"],["🤤","drooling"],["😂","laughing tears"],["✨","sparkles"],["🙈","see no evil"],["👀","eyes looking"],["💦","sweat drops"],["🍑","peach"],["🍒","cherries"],["🫶","heart hands"]] },
  { label: "Faces", items: [["😊","blush smile"],["😁","grin"],["🤣","rofl"],["😇","angel"],["🤩","star struck"],["🥳","party"],["😋","yum"],["😜","wink tongue"],["🤭","giggle"],["🤫","shush"],["🥺","pleading"],["😳","flushed"],["🫠","melting"],["😅","sweat smile"]] },
  { label: "Love", items: [["💘","heart arrow"],["💝","heart ribbon"],["💓","beating heart"],["💗","growing heart"],["💞","revolving hearts"],["❤️‍🔥","heart on fire"],["🤍","white heart"],["🖤","black heart"],["💜","purple heart"],["🌹","rose"],["💐","bouquet"],["💌","love letter"]] },
  { label: "Vibes", items: [["👍","thumbs up"],["👏","clap"],["🙏","please pray"],["👌","ok"],["💃","dance"],["🎉","party confetti"],["💯","100"],["⚡","lightning"],["💎","gem diamond"],["👑","crown"],["🎁","gift"],["💸","money"]] },
]
const GIF_TAGS = ["love", "kiss", "excited", "cat", "party", "lol", "wow", "yes"]
const PRESET_TAGS = ["Whale", "GFE", "Time Waster", "Lonely One", "Quick Buyer", "Content-Only", "Ghost", "No mass"]

// Infloww-style filter chips. "subscribers" is filtered in the browser from Fanvue insights; the rest are server views.
const CHIPS = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "mine", label: "Mine" },
  { value: "subscribers", label: "Subscribers" },
  { value: "whales", label: "$$$" },
  { value: "human", label: "Needs human" },
  { value: "followup", label: "Follow up" },
  { value: "shift", label: "My shift" },
]
const SORTS = [
  { value: "newest", label: "Newest" },
  { value: "priority", label: "Priority" },
  { value: "spend", label: "Top spenders" },
  { value: "unread", label: "Most unread" },
]

// Priority: who to answer first. Waiting fans, hot buyers and big spenders float up; time wasters sink.
function priorityScore(c: Conv) {
  const fanWaiting = c.lastSender === "fan"
  const hours = c.lastMessageAt ? (Date.now() - new Date(c.lastMessageAt).getTime()) / 3_600_000 : 0
  const bought = c.insights?.spending?.lastPurchaseAt
  let n = Math.min(c.totalSpendCents / 10_000, 20)
  if (c.needsHuman) n += 50
  if (fanWaiting || c.unread > 0) n += 40 + Math.min(hours, 24)
  if (c.tags.includes("Whale") || c.topSpender) n += 30
  if (bought && Date.now() - new Date(bought).getTime() < 2 * DAY) n += 25
  if (c.tags.includes("Time Waster")) n -= 40
  if (c.tags.includes("Muted")) n -= 30
  if (c.tags.includes("Ghost")) n -= 10
  return n
}

// Fan countries with their main timezone, so chatters see the fan's local time.
const COUNTRIES: [string, string][] = [
  ["United States (Eastern)", "America/New_York"], ["United States (Central)", "America/Chicago"], ["United States (Mountain)", "America/Denver"], ["United States (Pacific)", "America/Los_Angeles"],
  ["Canada", "America/Toronto"], ["Mexico", "America/Mexico_City"], ["Brazil", "America/Sao_Paulo"], ["Argentina", "America/Argentina/Buenos_Aires"],
  ["United Kingdom", "Europe/London"], ["Ireland", "Europe/Dublin"], ["France", "Europe/Paris"], ["Germany", "Europe/Berlin"], ["Spain", "Europe/Madrid"], ["Italy", "Europe/Rome"],
  ["Netherlands", "Europe/Amsterdam"], ["Poland", "Europe/Warsaw"], ["Turkey", "Europe/Istanbul"], ["Russia (Moscow)", "Europe/Moscow"],
  ["UAE", "Asia/Dubai"], ["Saudi Arabia", "Asia/Riyadh"], ["India", "Asia/Kolkata"], ["Pakistan", "Asia/Karachi"], ["Philippines", "Asia/Manila"],
  ["Japan", "Asia/Tokyo"], ["South Korea", "Asia/Seoul"], ["China", "Asia/Shanghai"], ["Australia (Sydney)", "Australia/Sydney"], ["New Zealand", "Pacific/Auckland"], ["South Africa", "Africa/Johannesburg"],
]
const localTime = (tz?: string) => {
  if (!tz) return ""
  try { return new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: tz }) } catch { return "" }
}

// Translator languages (Google codes).
const LANGS: [string, string][] = [
  ["Spanish", "es"], ["Portuguese", "pt"], ["French", "fr"], ["German", "de"], ["Italian", "it"], ["Dutch", "nl"], ["Polish", "pl"], ["Russian", "ru"],
  ["Turkish", "tr"], ["Arabic", "ar"], ["Hindi", "hi"], ["Japanese", "ja"], ["Korean", "ko"], ["Chinese", "zh-CN"], ["English", "en"],
]

// Smart Lists (Infloww-style): fans grouped by total spend or subscription length. Filtered in the browser from Fanvue insights.
const DAY = 86_400_000
const SMART_LISTS: { value: string; label: string; match: (c: { totalSpendCents: number; insights?: FanInsights | null }) => boolean }[] = [
  { value: "all", label: "All fans", match: () => true },
  { value: "spend100", label: "Spent $100+", match: (c) => c.totalSpendCents >= 10_000 },
  { value: "spend500", label: "Spent $500+", match: (c) => c.totalSpendCents >= 50_000 },
  { value: "sub3m", label: "Subscribed 3+ months", match: (c) => {
    const s = c.insights?.subscription?.createdAt
    return c.insights?.status === "subscriber" && !!s && Date.now() - new Date(s).getTime() >= 90 * DAY
  } },
  { value: "renewing", label: "Renews in 7 days", match: (c) => {
    const r = c.insights?.subscription?.renewsAt
    return c.insights?.status === "subscriber" && !!r && new Date(r).getTime() - Date.now() <= 7 * DAY
  } },
  { value: "expired", label: "Expired subscribers", match: (c) => c.insights?.status === "expired" },
]

// Pause the bot for one fan (Ryan, 2026-11-27): until resumed, or for a set time. Synced with OmniOFM Chatbot.
const PAUSE_OPTIONS = [
  { value: "hold", label: "Take over · pause until I resume", minutes: 0, short: "" },
  { value: "30", label: "Pause 30 minutes", minutes: 30, short: "30 minutes" },
  { value: "60", label: "Pause 1 hour", minutes: 60, short: "1 hour" },
  { value: "240", label: "Pause 4 hours", minutes: 240, short: "4 hours" },
]
import { api, roleRank } from "@/lib/api"
import { readCachedChats, readCachedMsgs, saveCachedChats, saveCachedMsgs, updateCachedChatsInWorkspace } from "@/lib/inbox-cache"
import { initials } from "@/lib/utils"
import { cn } from "@/lib/utils"

type Conv = {
  id: string; creatorId: string; creatorName: string; platform: string; fanHandle: string; fanName: string; fanAvatarUrl: string
  lastMessage: string; lastMessageAt: string | null; lastSender: string; unread: number; needsHuman: boolean
  automationPaused: boolean; pauseReason: string; pausedUntil?: string | null; totalSpendCents: number; tags: string[]; notes: string
  lawn?: Lawn
  replyingBy?: string; insights?: FanInsights | null; online?: boolean; lastSeenAt?: string | null; topSpender?: boolean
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
        it.type === "audio" && it.main ? (
          <audio key={it.id} src={it.main} controls preload="none" className="w-56 max-w-full" />
        ) : it.type === "video" && it.main ? (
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

// Reply goals for 💡 ideas (the API turns each into one prompt line).
const IDEA_TYPES: [string, string][] = [["", "Any"], ["casual", "Casual"], ["reengage", "Re-engage"], ["tip", "Ask for tip"], ["flirty", "Flirty"], ["upsell", "Upsell PPV"]]

export function LiveInbox() {
  const { user, workspace } = useWorkspace()
  const base = `/w/${workspace.slug}`
  // All inbox layout, tab, filter, and open-tab states persisted as a single JSON object in localStorage.
  const [layout, setLayout] = useState<InboxLayout>(DEFAULT_LAYOUT)
  const [layoutLoaded, setLayoutLoaded] = useState(false)
  useEffect(() => {
    setLayout(readInboxLayout(workspace.slug, user.id))
    setLayoutLoaded(true)
  }, [workspace.slug, user.id])
  useEffect(() => {
    if (!layoutLoaded) return
    try { window.localStorage.setItem(layoutKey(workspace.slug, user.id), JSON.stringify(layout)) } catch {}
  }, [layout, layoutLoaded, workspace.slug, user.id])
  const updateLayout = useCallback((patch: Partial<InboxLayout> | ((prev: InboxLayout) => Partial<InboxLayout>)) => {
    setLayout((prev) => ({ ...prev, ...(typeof patch === "function" ? patch(prev) : patch) }))
  }, [])
  const {
    showList, showFan, showCreatorRail, infoClosed, tab, listTab, sort, smartList, panelTab, openTabs, activeId,
    density, fontSize, timestamps, listWidth, fanWidth, showQuickEmoji, sendOnEnter, autoFocusComposer,
    showOpenTabs, showHeaderMeta, showListMeta, soundEnabled, guardEnabled, guardBlock,
  } = layout
  const soundRef = useRef(soundEnabled)
  soundRef.current = soundEnabled
  const autoFocusRef = useRef(autoFocusComposer)
  autoFocusRef.current = autoFocusComposer
  const setTab = (v: string) => updateLayout({ tab: v })
  const setListTab = (v: ListTab) => updateLayout({ listTab: v })
  const setSort = (v: string) => updateLayout({ sort: v })
  const setSmartList = (v: string) => updateLayout({ smartList: v })
  const setPanelTab = (v: PanelTab) => updateLayout({ panelTab: v })
  const setOpenTabs = (fn: string[] | ((prev: string[]) => string[])) =>
    updateLayout((p) => ({ openTabs: typeof fn === "function" ? fn(p.openTabs) : fn }))
  const setActiveId = (id: string | null) => updateLayout({ activeId: id })
  const toggleInfo = () => updateLayout((p) => ({ infoClosed: !p.infoClosed }))
  // Phones (< 768px) get bottom sheets; bigger screens get dialogs.
  const [isPhone, setIsPhone] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)")
    const update = () => setIsPhone(mq.matches)
    update()
    mq.addEventListener("change", update)
    return () => mq.removeEventListener("change", update)
  }, [])
  const [find, setFind] = useState<string | null>(null) // search inside the open chat (null = closed)
  const [ladder, setLadder] = useState<Ladder | null>(null)
  const [prior, setPrior] = useState<Record<string, string>>({}) // vault items already sent / bought in the open chat
  // Who is typing a reply in which chat (a teammate, not me). Everyone can open every chat; this only shows who is on it.
  const [replying, setReplying] = useState<Record<string, string>>({})
  const typedAtRef = useRef(0)
  const inRef = useRef<HTMLTextAreaElement>(null)
  const [emojiQ, setEmojiQ] = useState("")
  const [emojiGroup, setEmojiGroup] = useState(0)
  const userIdRef = useRef(user.id)
  const whoReplies = (c: { id: string; replyingBy?: string }) => (c.id in replying ? replying[c.id] : c.replyingBy) || ""
  const [vaultOpen, setVaultOpen] = useState(false)
  // Pending attachment shown above the composer (like the Chatbot): nothing is sent until Send.
  type Pending = { kind: "file"; file: File; url: string } | { kind: "vault"; items: VaultAsset[] }
  const [pend, setPend] = useState<Pending | null>(null)
  const [pendGif, setPendGif] = useState<GifItem | null>(null)
  const [pendPrice, setPendPrice] = useState("")
  const fileRef = useRef<HTMLInputElement>(null)
  const [gifOpen, setGifOpen] = useState(false)
  const [gifQuery, setGifQuery] = useState("")
  const [gifs, setGifs] = useState<GifItem[]>([])
  const [gifLoading, setGifLoading] = useState(false)
  useEffect(() => {
    if (!gifOpen) return
    const t = setTimeout(() => {
      setGifLoading(true)
      api<{ gifs: GifItem[] }>(`${base}/gifs?q=${encodeURIComponent(gifQuery.trim())}`)
        .then((d) => setGifs(d.gifs ?? []))
        .catch(() => setGifs([]))
        .finally(() => setGifLoading(false))
    }, gifQuery ? 250 : 0)
    return () => clearTimeout(t)
  }, [gifOpen, gifQuery, base])
  const [botSheet, setBotSheet] = useState(false)
  const [profileSheet, setProfileSheet] = useState(false)
  const [q, setQ] = useState("")
  const [creator, setCreator] = useState("all")
  // The left sidebar picks the creator via ?creator=<id>
  const searchParams = useSearchParams()
  const creatorParam = searchParams.get("creator") ?? "all"
  const chatParam = searchParams.get("c") // deep link from the Message dashboard
  useEffect(() => setCreator(creatorParam), [creatorParam])
  const [scripts, setScripts] = useState<Script[]>([])
  const [translated, setTranslated] = useState<Record<string, string>>({}) // message id -> English text
  const [translating, setTranslating] = useState(false)
  // AI reply ideas (OpenRouter). The chatter picks one; it only fills the text box.
  const [ideas, setIdeas] = useState<string[]>([])
  const [ideasOpen, setIdeasOpen] = useState(false)
  const [ideasLoading, setIdeasLoading] = useState(false)
  const [ideaType, setIdeaType] = useState("") // "" = any; else a reply goal (casual, reengage, tip, flirty, upsell)
  const [list, setList] = useState<Conv[] | null>(() => readCachedChats<Conv>(workspace.slug, "all", "all"))
  // Unread per creator for the sidebar badges; only recounted from the unfiltered list so other creators keep their badges.
  useEffect(() => {
    if (creator !== "all" || q || !list) return
    const counts: Record<string, number> = {}
    list.forEach((c) => { counts[c.creatorId] = (counts[c.creatorId] ?? 0) + c.unread })
    window.dispatchEvent(new CustomEvent("creator-unread", { detail: counts }))
  }, [list, creator, q])
  const [syncingList, setSyncingList] = useState(false)
  const [listError, setListError] = useState("")
  const [active, setActive] = useState<Conv | null>(null)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [warning, setWarning] = useState("")
  const [loadingChat, setLoadingChat] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [webhooksLive, setWebhooksLive] = useState(false)
  const [text, setText] = useState("")
  const [quote, setQuote] = useState("") // quoted reply: the fan message being answered
  const [sending, setSending] = useState(false)
  const [mobileChat, setMobileChat] = useState(false)
  // Hide the phone bottom tabs while a chat is open so the composer has room.
  useEffect(() => {
    if (mobileChat) document.body.dataset.chatOpen = "1"
    else delete document.body.dataset.chatOpen
    return () => { delete document.body.dataset.chatOpen }
  }, [mobileChat])
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement>(null)
  // Older history loaded by scrolling up, kept per chat so the 8s refresh (latest 200) doesn't drop it.
  const topRef = useRef<HTMLDivElement>(null)
  const olderRef = useRef<{ convId: string; msgs: Msg[] }>({ convId: "", msgs: [] })
  const [hasOlder, setHasOlder] = useState(true)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const activeRef = useRef<string | null>(null)
  activeRef.current = activeId
  // AI fan memory (built in the background by the API) for the open chat.
  const [memory, setMemory] = useState<FanMemory | null>(null)
  const loadMemory = useCallback((id: string) => {
    api<FanMemory>(`${base}/conversations/${id}/memory`).then((m) => { if (activeRef.current === id) setMemory(m) }).catch(() => {})
  }, [base])
  useEffect(() => { setMemory(null); if (activeId) loadMemory(activeId) }, [activeId, loadMemory])
  // While the API updates the memory in the background, check again every 5 s (in case the live event is missed).
  useEffect(() => {
    if (!memory?.updating || !activeId) return
    const t = setTimeout(() => loadMemory(activeId), 5000)
    return () => clearTimeout(t)
  }, [memory, activeId, loadMemory])
  const listSeqRef = useRef(0)
  const chatSeqRef = useRef(0)
  const needsResyncRef = useRef(false)

  useEffect(() => {
    api<{ scripts: Script[] }>(`${base}/scripts`).then((d) => setScripts(d.scripts)).catch(() => {})
  }, [base])

  useEffect(() => {
    if (!q.trim()) {
      const cached = readCachedChats<Conv>(workspace.slug, tab === "subscribers" ? "all" : tab, creator)
      if (cached) setList(cached)
    }
  }, [workspace.slug, tab, creator, q])

  const loadList = useCallback(() => {
    const seq = ++listSeqRef.current
    const search = q.trim()
    const view = tab === "subscribers" ? "all" : tab // Subscribers chip filters "all" in the browser
    const p = new URLSearchParams({ filter: view })
    if (search) p.set("q", search)
    if (creator !== "all") p.set("creator", creator)
    setSyncingList(true)
    return api<{ conversations: Conv[] }>(`${base}/conversations?${p}`)
      .then((d) => {
        if (seq !== listSeqRef.current) return
        if (!search) saveCachedChats(workspace.slug, view, creator, d.conversations)
        setList(d.conversations)
        setListError("")
      })
      .catch((e) => {
        if (seq !== listSeqRef.current) return
        setListError(e instanceof Error ? e.message : "Could not sync conversations")
        setList((prev) => prev ?? [])
      })
      .finally(() => {
        if (seq === listSeqRef.current) setSyncingList(false)
      })
  }, [base, workspace.slug, tab, q, creator])

  useEffect(() => {
    const t = setTimeout(() => { void loadList() }, q ? 250 : 0)
    return () => clearTimeout(t)
  }, [loadList, q])

  const loadChat = useCallback((id: string, quiet = false) => {
    const seq = ++chatSeqRef.current
    if (!quiet) setLoadingChat(true)
    return api<{ conversation: Conv; messages: Msg[]; syncWarning?: string; ladder?: Ladder; priorAssets?: Record<string, string> }>(`${base}/conversations/${id}`)
      .then((d) => {
        if (activeRef.current !== id || seq !== chatSeqRef.current) return
        const conv = { ...d.conversation, unread: 0 }
        saveCachedMsgs(workspace.slug, id, d.messages)
        setActive(conv)
        const kept = olderRef.current.convId === id && d.messages.length
          ? olderRef.current.msgs.filter((m) => m.createdAt < d.messages[0].createdAt) : []
        setMsgs([...kept, ...d.messages])
        setLadder(d.ladder ?? null)
        setPrior(d.priorAssets ?? {})
        setWarning(d.syncWarning ?? "")
        setList((prev) => prev?.map((c) => (c.id === id ? conv : c)) ?? prev)
        updateCachedChatsInWorkspace<Conv>(workspace.slug, (rows) =>
          rows.map((c) => (c.id === id ? conv : c)),
        )
      })
      .catch((e) => {
        if (activeRef.current !== id || seq !== chatSeqRef.current) return
        const msg = e instanceof Error ? e.message : "Could not refresh messages"
        if (!quiet) toast.error(msg)
        else setWarning((prev) => prev || "Connection interrupted; showing locally saved messages.")
      })
      .finally(() => {
        if (seq === chatSeqRef.current) {
          setLoadingChat(false)
        }
      })
  }, [base, workspace.slug])

  // Live updates via SSE: refetch list and active chat on server events, and resync on reconnect.
  useEffect(() => {
    const es = new EventSource(`/api/crm${base}/stream`)
    const resyncIfNeeded = () => {
      if (!needsResyncRef.current) return
      needsResyncRef.current = false
      void loadList()
      if (activeRef.current) void loadChat(activeRef.current, true)
    }
    es.addEventListener("hello", (e) => {
      setStreaming(true)
      try {
        const d = JSON.parse((e as MessageEvent).data || "{}") as { webhooksLive?: boolean }
        setWebhooksLive(Boolean(d.webhooksLive))
      } catch {
        setWebhooksLive(false)
      }
      resyncIfNeeded()
    })
    es.onopen = () => {
      setStreaming(true)
      resyncIfNeeded()
    }
    es.onmessage = (e) => {
      try {
        const ev = JSON.parse(e.data) as { type: string; id?: string; by?: string; data?: string }
        if (ev.type === "memory" && ev.id) {
          if (ev.id === activeRef.current) loadMemory(ev.id)
          return
        }
        if (ev.type === "presence" && ev.id) {
          // A teammate started or stopped typing: only update the label, no refetch while they type.
          if (ev.by === userIdRef.current) return
          if (ev.data) setReplying((p) => ({ ...p, [ev.id!]: ev.data! }))
          else { setReplying((p) => { const n = { ...p }; delete n[ev.id!]; return n }); void loadList() }
          return
        }
        void loadList()
        if (soundRef.current && ev.type === "message") playChime()
        if (activeRef.current && (!ev.id || ev.id === activeRef.current)) {
          void loadChat(activeRef.current, true)
        }
      } catch {}
    }
    es.onerror = () => {
      setStreaming(false)
      needsResyncRef.current = true
    }
    return () => {
      es.close()
      setStreaming(false)
    }
  }, [base, loadList, loadChat])

  // Safety-net background polling + instant catch-up on tab focus / visibility / reconnect so chats never go out of sync.
  useEffect(() => {
    const listInterval = streaming && webhooksLive ? 25_000 : 10_000
    const t = setInterval(() => {
      if (!document.hidden) void loadList()
    }, listInterval)
    const resync = () => {
      if (document.hidden) return
      void loadList()
      if (activeRef.current) void loadChat(activeRef.current, true)
    }
    document.addEventListener("visibilitychange", resync)
    window.addEventListener("focus", resync)
    window.addEventListener("online", resync)
    return () => {
      clearInterval(t)
      document.removeEventListener("visibilitychange", resync)
      window.removeEventListener("focus", resync)
      window.removeEventListener("online", resync)
    }
  }, [loadList, loadChat, streaming, webhooksLive])

  // Poll the open chat from Fanvue while the tab is visible.
  useEffect(() => {
    if (!activeId) return
    const chatInterval = streaming && webhooksLive ? 15_000 : 4_000
    const t = setInterval(() => { if (!document.hidden) void loadChat(activeId, true) }, chatInterval)
    return () => clearInterval(t)
  }, [activeId, loadChat, streaming, webhooksLive])

  // Stick to the bottom when the chat changes or a newer message arrives (not when older ones are added on top).
  const lastMsgId = msgs[msgs.length - 1]?.id
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }) }, [activeId, lastMsgId])

  // Scroll to the top of the chat → load 50 older messages, keeping the scroll position.
  const loadOlder = useCallback(async () => {
    const id = activeRef.current
    if (!id || loadingOlder || !hasOlder || msgs.length === 0) return
    const viewport = topRef.current?.closest<HTMLElement>("[data-slot=scroll-area-viewport]")
    const prevHeight = viewport?.scrollHeight ?? 0
    setLoadingOlder(true)
    try {
      const d = await api<{ messages: Msg[]; hasMore: boolean }>(`${base}/conversations/${id}/messages?before=${encodeURIComponent(msgs[0].createdAt)}`)
      if (activeRef.current !== id) return
      const seen = new Set(msgs.map((m) => m.id))
      const older = d.messages.filter((m) => !seen.has(m.id))
      olderRef.current = { convId: id, msgs: [...older, ...(olderRef.current.convId === id ? olderRef.current.msgs : [])] }
      setMsgs((cur) => [...older, ...cur])
      setHasOlder(d.hasMore && older.length > 0)
      requestAnimationFrame(() => { if (viewport) viewport.scrollTop += viewport.scrollHeight - prevHeight })
    } catch {
      toast.error("Could not load older messages")
    } finally {
      setLoadingOlder(false)
    }
  }, [base, msgs, hasOlder, loadingOlder])

  useEffect(() => {
    const el = topRef.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) void loadOlder() })
    io.observe(el)
    return () => io.disconnect()
  }, [loadOlder])

  // Tapping a fan's avatar opens their profile as a bottom sheet (small screens only; wide screens have the side panel).
  function openProfile() {
    if (window.matchMedia("(max-width: 1279px)").matches) setProfileSheet(true)
  }

  function open(id: string, showOnMobile = true) {
    if (olderRef.current.convId !== id) { olderRef.current = { convId: id, msgs: [] }; setHasOlder(true) }
    const cachedMsgs = readCachedMsgs<Msg>(workspace.slug, id)
    setOpenTabs((t) => (t.includes(id) ? t : [...t, id].slice(-8)))
    setActiveId(id)
    setActive(list?.find((c) => c.id === id) ?? null)
    setMsgs(cachedMsgs ?? [])
    setWarning("")
    setText("")
    if (showOnMobile) setMobileChat(true)
    setList((l) => l?.map((c) => (c.id === id ? { ...c, unread: 0 } : c)) ?? l)
    updateCachedChatsInWorkspace<Conv>(workspace.slug, (rows) =>
      rows.map((c) => (c.id === id ? { ...c, unread: 0 } : c)),
    )
    void loadChat(id, Boolean(cachedMsgs?.length))
    if (autoFocusRef.current) setTimeout(() => inRef.current?.focus(), 0)
  }

  // Open the saved conversation (or the first conversation by default) once layout & list load.
  const restoredChatRef = useRef(false)
  useEffect(() => {
    if (!layoutLoaded || !list || list.length === 0) return
    if (chatParam) return
    if (!restoredChatRef.current) {
      restoredChatRef.current = true
      const target = layout.activeId && list.some((c) => c.id === layout.activeId) ? layout.activeId : list[0].id
      open(target, false)
      return
    }
    if (!activeId) open(list[0].id, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutLoaded, list, activeId, chatParam])

  // Picking a creator profile also switches the open chat to that creator's latest chat.
  useEffect(() => {
    if (creator === "all" || !active || active.creatorId === creator) return
    const first = list?.find((c) => c.creatorId === creator)
    if (first) open(first.id, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creator, list])

  async function patch(body: Record<string, unknown>, ok?: string) {
    if (!active) return
    const targetId = active.id
    const applyLocal = (c: Conv): Conv => {
      if (c.id !== targetId) return c
      const next = { ...c }
      if (Array.isArray(body.tags)) next.tags = body.tags as string[]
      if (typeof body.notes === "string") next.notes = body.notes
      if (body.lawn) next.lawn = body.lawn as Lawn
      if (typeof body.automationPaused === "boolean") {
        next.automationPaused = body.automationPaused
        next.needsHuman = false
        if (!body.automationPaused) {
          next.pauseReason = ""
          next.pausedUntil = null
        } else {
          const mins = typeof body.pauseMinutes === "number" ? body.pauseMinutes : 0
          next.pausedUntil = mins > 0 ? new Date(Date.now() + mins * 60_000).toISOString() : null
        }
      }
      return next
    }
    setActive((prev) => (prev ? applyLocal(prev) : prev))
    setList((prev) => prev?.map(applyLocal) ?? prev)
    updateCachedChatsInWorkspace<Conv>(workspace.slug, (rows) => rows.map(applyLocal))

    try {
      const r = await api<{ warning?: string }>(`${base}/conversations/${targetId}`, { method: "PATCH", body })
      if (r?.warning) toast.warning(r.warning)
      else if (ok) toast(ok)
      void loadChat(targetId, true)
      void loadList()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save")
      void loadChat(targetId, true)
      void loadList()
    }
  }

  // Put an emoji where the cursor is (not always at the end).
  function insertEmoji(em: string) {
    const el = inRef.current
    if (!el) return setText((t) => t + em)
    const start = el.selectionStart ?? text.length
    const end = el.selectionEnd ?? start
    setText(text.slice(0, start) + em + text.slice(end))
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + em.length, start + em.length) })
  }

  function clearPending() {
    setPend((p) => { if (p?.kind === "file") URL.revokeObjectURL(p.url); return null })
    setPendGif(null)
    setPendPrice("")
  }
  // Device file: just preview it; it is uploaded to Fanvue when Send is pressed.
  const [recording, setRecording] = useState(false)
  const [recSec, setRecSec] = useState(0)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const recStreamRef = useRef<MediaStream | null>(null)
  const recTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const recCancelRef = useRef(false)

  function stopRecording(cancel = false) {
    recCancelRef.current = cancel
    if (recTimerRef.current) { clearInterval(recTimerRef.current); recTimerRef.current = null }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop()
    }
    recStreamRef.current?.getTracks().forEach((t) => t.stop())
    recStreamRef.current = null
    setRecording(false)
    setRecSec(0)
  }

  async function startRecording() {
    if (recording) { stopRecording(false); return }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      return void toast.error("Voice recording is not supported in this browser")
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported(m))
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream)
      const chunks: BlobPart[] = []
      recCancelRef.current = false
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data) }
      rec.onstop = () => {
        if (recCancelRef.current || chunks.length === 0) return
        const baseMime = (rec.mimeType || "audio/webm").split(";")[0]
        const ext = baseMime.includes("mp4") ? "m4a" : baseMime.includes("ogg") ? "ogg" : "webm"
        const file = new File([new Blob(chunks, { type: baseMime })], `voice-note-${Date.now()}.${ext}`, { type: baseMime })
        pickFile(file)
      }
      recorderRef.current = rec
      recStreamRef.current = stream
      rec.start()
      setRecording(true)
      setRecSec(0)
      recTimerRef.current = setInterval(() => setRecSec((s) => s + 1), 1000)
    } catch {
      toast.error("Microphone permission denied")
    }
  }
  useEffect(() => () => { stopRecording(true) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function pickFile(f: File) {
    if (!/^(image\/(jpeg|png|webp|gif)|video\/(mp4|quicktime)|audio\/(mpeg|mp3|mp4|x-m4a|wav|wave|x-wav|ogg|webm))$/.test(f.type)) {
      return void toast.error("Only JPG, PNG, WebP, GIF, MP4, MOV or audio (MP3, M4A, WAV, OGG, WEBM) files")
    }
    if (f.size > 100 * 1024 * 1024) return void toast.error("File is over 100 MB")
    clearPending()
    setPend({ kind: "file", file: f, url: URL.createObjectURL(f) })
  }
  useEffect(() => { clearPending() }, [activeId]) // eslint-disable-line react-hooks/exhaustive-deps

  const guardHits = guardEnabled ? findGuardHits(text) : []

  async function send() {
    if (!active || (!text.trim() && !pend && !pendGif) || sending) return
    if (guardEnabled && guardBlock && guardHits.length > 0) {
      return void toast.error(`Message Guard blocked risky word(s): ${guardHits.join(", ")}`)
    }
    const targetId = active.id
    const gif = pendGif
    const cents = pend && pendPrice.trim() ? Math.round(Number(pendPrice) * 100) : 0
    if (cents && (!Number.isFinite(cents) || cents < 300 || cents > 50000)) return void toast.error("Price must be $3 to $500")
    const typed = text.trim()
    const bodyText = quote && typed ? `> ${quote.slice(0, 140).replace(/\n/g, " ")}\n\n${typed}` : typed
    const previewText = bodyText || (gif ? "Sent a GIF" : "Sent media")
    setSending(true)
    try {
      let media: Record<string, unknown> = {}
      if (pend?.kind === "file") {
        const fd = new FormData()
        fd.append("file", pend.file)
        const up = await fetch(`/api/crm${base}/conversations/${targetId}/upload`, { method: "POST", body: fd, credentials: "same-origin" })
        const d = await up.json().catch(() => ({}))
        if (!up.ok) throw new Error(d.error ?? "Upload failed")
        media = { fanvueMediaIds: [d.id], mediaType: d.mediaType, priceCents: cents }
      } else if (pend?.kind === "vault") {
        media = {
          vaultAssetIds: pend.items.filter((i) => !i.fv).map((i) => i.id),
          fanvueMediaIds: pend.items.filter((i) => i.fv).map((i) => i.id),
          mediaType: pend.items.find((i) => i.fv)?.mediaType, priceCents: cents,
        }
      }
      const res = await api<{ ok: boolean; message?: Msg; warning?: string }>(`${base}/conversations/${targetId}/messages`, {
        method: "POST",
        body: { text: bodyText, ...media, ...(gif ? { gif } : {}) },
      })
      if (res.warning) toast(res.warning)
      const created: Msg = res.message ?? {
        id: `local-${Date.now()}`,
        sender: "chatter",
        sentByName: user.name || user.email,
        text: bodyText,
        tipCents: 0,
        priceCents: 0,
        vaultTitle: "",
        mediaCount: 0,
        mediaType: "",
        gifUrl: gif?.url ?? "",
        unlocked: false,
        createdAt: new Date().toISOString(),
      }
      setMsgs((prev) => {
        const next = prev.some((m) => m.id === created.id) ? prev : [...prev, created]
        saveCachedMsgs(workspace.slug, targetId, next)
        return next
      })
      const nowIso = created.createdAt || new Date().toISOString()
      const updateConv = (rows: Conv[]) =>
        rows
          .map((c) =>
            c.id === targetId
              ? { ...c, lastMessage: previewText.slice(0, 500), lastMessageAt: nowIso, lastSender: "chatter", unread: 0, needsHuman: false }
              : c,
          )
          .sort((a, b) => (b.lastMessageAt ? Date.parse(b.lastMessageAt) : 0) - (a.lastMessageAt ? Date.parse(a.lastMessageAt) : 0))
      setActive((prev) =>
        prev && prev.id === targetId
          ? { ...prev, lastMessage: previewText.slice(0, 500), lastMessageAt: nowIso, lastSender: "chatter", unread: 0, needsHuman: false }
          : prev,
      )
      setList((prev) => (prev ? updateConv(prev) : prev))
      updateCachedChatsInWorkspace<Conv>(workspace.slug, updateConv)
      setText("")
      setQuote("")
      clearPending()
      void loadChat(targetId, true)
      void loadList()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Message not sent")
    } finally {
      setSending(false)
    }
  }

  const openedParam = useRef<string | null>(null)
  useEffect(() => {
    // Wait for the saved layout first, or loading it would overwrite the chat opened from the link.
    if (layoutLoaded && chatParam && list && openedParam.current !== chatParam && list.some((c) => c.id === chatParam)) {
      openedParam.current = chatParam
      open(chatParam)
    }
  })

  // {name} in a script becomes the fan's nickname (LAWN name, else first name).
  const fillScript = (body: string) =>
    body.replace(/\{(name|nickname)\}/gi, active?.lawn?.name?.trim() || (active ? fanLabel(active).split(" ")[0] : "") || "there")
  async function translateText(txt: string, to: string) {
    const r = await api<{ text: string }>(`${base}/translate`, { method: "POST", body: { text: txt, to } })
    return r.text
  }
  async function translateMsg(m: Msg) {
    if (translated[m.id]) { setTranslated(({ [m.id]: _, ...rest }) => rest); return }
    try { const t = await translateText(m.text, "en"); setTranslated((x) => ({ ...x, [m.id]: t })) }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not translate") }
  }
  async function loadIdeas(type = ideaType) {
    if (!active) return
    setIdeaType(type)
    setIdeasOpen(true); setIdeasLoading(true); setIdeas([])
    try {
      const r = await api<{ suggestions: string[] }>(`${base}/conversations/${active.id}/suggest${type ? `?type=${type}` : ""}`, { method: "POST" })
      setIdeas(r.suggestions ?? [])
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not get suggestions"); setIdeasOpen(false) }
    finally { setIdeasLoading(false) }
  }
  async function translateDraft(to: string) {
    if (!text.trim()) return
    setTranslating(true)
    try { setText(await translateText(text, to)) }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not translate") }
    finally { setTranslating(false) }
  }

  const scriptMatches = text.startsWith("/") ? scripts.filter((s) => s.shortcut.startsWith(text.split(" ")[0])) : []
  const totalUnread = (list ?? []).reduce((s, c) => s + c.unread, 0)
  const maxSpend = Math.max(0, ...(list ?? []).map((c) => c.totalSpendCents))
  // Chips: "subscribers" is filtered here from Fanvue insights. Sorting is done here too.
  const shown = (list ?? [])
    .filter((c) => tab !== "subscribers" || c.insights?.status === "subscriber")
    .filter((c) => (SMART_LISTS.find((l) => l.value === smartList) ?? SMART_LISTS[0]).match(c))
    .sort((a, b) => sort === "priority" ? priorityScore(b) - priorityScore(a)
      : sort === "spend" ? b.totalSpendCents - a.totalSpendCents
      : sort === "unread" ? b.unread - a.unread
      : new Date(b.lastMessageAt ?? 0).getTime() - new Date(a.lastMessageAt ?? 0).getTime())
  const subsCount = (list ?? []).filter((c) => c.insights?.status === "subscriber").length
  const alertCount = (list ?? []).filter((c) => !c.tags.includes("Muted") && (c.needsHuman || c.unread > 0)).length

  const listWidthCls = listWidth === "narrow" ? "md:w-64" : listWidth === "wide" ? "md:w-80 lg:w-96" : "md:w-72 lg:w-80"

  return (
    <div className="flex h-[calc(100svh-var(--tabs-h))] min-w-0">
      {showCreatorRail && <CreatorRail />}
      {/* Conversation list */}
      <div className={cn("w-full shrink-0 flex-col border-r", listWidthCls, mobileChat ? "hidden" : "flex", showList ? "md:flex" : "md:hidden")}>
        {/* Phones: the search row stays pinned; md+ pins the whole header above the list */}
        <div className="border-b px-3 pt-2 pb-1.5 md:border-b-0 md:pt-2.5 md:pb-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 md:basis-full">
              <SidebarTrigger className="size-8 shrink-0" />
              <div className="relative min-w-0 flex-1">
                <Search className="absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" />
                <Input placeholder="Search fans…" className="h-8 rounded-lg border-0 bg-muted pl-8 text-xs shadow-none" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
            </div>
            <h1 className="sr-only font-display text-lg font-bold tracking-tight md:not-sr-only">Inbox</h1>
            <span title={streaming ? "Live updates connected" : "Background sync active"}
              className={cn("hidden size-1.5 shrink-0 rounded-full md:block", syncingList ? "animate-pulse bg-brand" : streaming ? "bg-emerald-500" : "bg-muted-foreground/40")} />
            <Select value={sort} onValueChange={setSort}>
              <SelectTrigger size="sm" className="h-8 shrink-0 gap-1 border-0 bg-muted px-2 text-xs shadow-none md:ml-auto md:h-7" aria-label="Sort chats">
                <ArrowDownUp className="size-3" /><span className="hidden md:inline"><SelectValue /></span>
              </SelectTrigger>
              <SelectContent align="end">{SORTS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
            </Select>
            <SplitInbox base={base} creatorId={creator} onDone={() => void loadList()} />
            <ShiftNotes base={base} />
            <NotificationBell />
          </div>
        </div>
        <ScrollArea className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:block!">
          {/* Phones: the creator row and filters scroll away with the list; md+ keeps them pinned */}
          <div className="md:sticky md:top-0 md:z-10 md:bg-background">
            <div className="space-y-1.5 border-b px-3 pt-2 pb-1.5 md:space-y-2 md:pt-2 md:pb-2">
              {/* Phones: creator profiles as a row (the creator column is hidden below md) */}
              <CreatorRail variant="row" />
              <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none]">
                {CHIPS.map((v) => {
                  const count = v.value === "unread" ? totalUnread : v.value === "subscribers" ? subsCount : 0
                  return (
                    <button key={v.value} onClick={() => setTab(v.value)}
                      className={cn("flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors",
                        tab === v.value ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}>
                      {v.label}
                      {count > 0 && <span className="rounded-full bg-brand px-1.5 font-data text-[10px] leading-4 text-brand-foreground">{count}</span>}
                    </button>
                  )
                })}
                <Select value={smartList} onValueChange={setSmartList}>
                  <SelectTrigger size="sm" className="ml-auto h-7 w-auto shrink-0 border-0 bg-transparent px-2 text-xs text-muted-foreground shadow-none hover:bg-muted hover:text-foreground" aria-label="Smart list">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="end">{SMART_LISTS.map((l) => <SelectItem key={l.value} value={l.value}>{l.label}{l.value !== "all" ? ` (${(list ?? []).filter(l.match).length})` : ""}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            {listError && (
              <div className="flex items-center gap-2 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                <AlertTriangle className="size-3 shrink-0" />
                <span className="truncate">{listError}</span>
              </div>
            )}
            <ListTabs className="grid border-b p-1 md:hidden" value={listTab} onChange={setListTab} count={alertCount} />
          </div>
          {list === null && <Loader2 className="mx-auto my-8 size-5 animate-spin text-muted-foreground" />}
          {listTab === "messages" ? (
            <>
              {list && shown.length === 0 && (
                <div className="space-y-2 p-6 text-center text-sm text-muted-foreground">
                  {tab === "all" && smartList === "all" && !q && creator === "all" ? (
                    <>
                      <p>No conversations yet.</p>
                      {roleRank[workspace.role] < roleRank.management ? <p>No creators are assigned to you yet. Ask a manager to assign you.</p> : <p>Connect Fanvue on the <Link href={`/crm/${workspace.slug}/connections`} className="font-medium text-foreground underline">Connections</Link> page to sync your chats.</p>}
                    </>
                  ) : <p>No conversations match.</p>}
                </div>
              )}
              {shown.map((c) => (
                <button key={c.id} onClick={() => open(c.id)}
                  className={cn("flex w-full gap-3 border-b px-3 py-3 text-left transition hover:bg-muted/50", c.id === activeId && "bg-muted")}>
                  {showListMeta && (
                    <div role="button" aria-label="Fan profile" className="flex w-14 shrink-0 cursor-pointer flex-col items-center gap-1"
                      onClick={(e) => { e.stopPropagation(); open(c.id); openProfile() }}>
                      <SpendRing cents={c.totalSpendCents} maxCents={maxSpend} online={c.online} insights={c.insights} />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {showListMeta && <SubscribedPill insights={c.insights} />}
                      <span className={cn("truncate text-sm", c.unread > 0 ? "font-semibold" : "font-medium")}>{fanLabel(c)}</span>
                      {showListMeta && (
                        <span className="ml-auto flex shrink-0 items-center gap-1">
                          <LastSpendPill insights={c.insights} />
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <p className={cn("flex min-w-0 flex-1 items-center gap-1 truncate text-xs", c.unread > 0 ? "font-medium text-foreground" : "text-muted-foreground")}>
                        {whoReplies(c)
                          ? <span className="truncate font-medium text-brand">{whoReplies(c)} is replying…</span>
                          : c.lastMessage === "[media]" ? <><ImageIcon className="size-3.5 shrink-0" />Media</> : c.lastMessage || <span className="italic">No messages yet</span>}
                      </p>
                      <span className={cn("shrink-0 text-[11px]", c.unread > 0 ? "text-brand" : "text-muted-foreground")}>{ago(c.lastMessageAt)}</span>
                      {c.tags.includes("Muted") && <BellOff className="size-3 shrink-0 text-muted-foreground" aria-label="Muted" />}
                      {c.unread > 0
                        ? <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-brand font-data text-[10px] text-brand-foreground">{c.unread}</span>
                        : c.lastSender !== "fan" && c.lastMessage && <CheckCheck className="size-3.5 shrink-0 text-sky-500" aria-label="Sent" />}
                    </div>
                    {showListMeta && (
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className="truncate text-[11px] text-muted-foreground">{c.creatorName.split(" ")[0]}</span>
                        {c.tags.includes("Whale") && <Badge className="h-4 bg-amber-500 px-1 text-[10px] text-white">Whale</Badge>}
                        {(c.needsHuman || c.automationPaused) && <Badge variant="destructive" className="h-4 px-1 text-[10px]">Human</Badge>}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </>
          ) : (
            (() => {
              const alerts = (list ?? []).filter((c) => !c.tags.includes("Muted") && (c.needsHuman || c.unread > 0))
              if (list && alerts.length === 0) {
                return <p className="p-6 text-center text-sm text-muted-foreground">All caught up — no unread or human-handoff alerts.</p>
              }
              return alerts.map((c) => (
                <button key={c.id} onClick={() => open(c.id)}
                  className={cn("flex w-full items-start gap-3 border-b px-3 py-3 text-left transition hover:bg-muted/50", c.id === activeId && "bg-muted")}>
                  <Avatar className="size-9 shrink-0">
                    {c.fanAvatarUrl && <AvatarImage src={c.fanAvatarUrl} alt="" />}
                    <AvatarFallback className="text-xs font-semibold">{initials(fanLabel(c))}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">{fanLabel(c)}</span>
                      <span className="shrink-0 text-[11px] text-muted-foreground">{ago(c.lastMessageAt)}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      {c.needsHuman && <Badge variant="destructive" className="h-4 px-1 text-[10px]">Needs human</Badge>}
                      {c.unread > 0 && <Badge className="h-4 bg-brand px-1 text-[10px] text-brand-foreground">{c.unread} unread</Badge>}
                      <span className="truncate text-[11px] text-muted-foreground">{c.creatorName.split(" ")[0]}</span>
                    </div>
                    {c.lastMessage && <p className="mt-1 truncate text-xs text-muted-foreground">{c.lastMessage}</p>}
                  </div>
                </button>
              ))
            })()
          )}
        </ScrollArea>
        {/* md+: the view switcher stays below the list (phones have it inside the scroll above) */}
        <ListTabs className="hidden border-t p-1.5 md:grid" value={listTab} onChange={setListTab} count={alertCount} />
      </div>

      {/* Chat */}
      <div className={cn("min-w-0 flex-1 flex-col md:flex", mobileChat ? "flex" : "hidden")}>
        {!active ? (
          <div className="flex flex-1 flex-col">
            {!showList && (
              <div className="hidden items-center gap-1.5 border-b px-3 py-2.5 md:flex">
                <SidebarTrigger className="size-8 shrink-0" />
                <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label="Show conversation list"
                  onClick={() => updateLayout({ showList: true })}>
                  <PanelLeftOpen className="size-4" />
                </Button>
                <span className="text-sm font-medium">Inbox</span>
              </div>
            )}
            <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
              {showList ? "Select a conversation" : (
                <Button variant="outline" size="sm" onClick={() => updateLayout({ showList: true })}>
                  <PanelLeftOpen className="mr-1.5 size-4" />Show conversation list
                </Button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Open chats as tabs */}
            {showOpenTabs && openTabs.length > 1 && (
              <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b bg-muted/30 px-2 py-1 [scrollbar-width:none]">
                {openTabs.map((id) => {
                  const c = list?.find((x) => x.id === id)
                  if (!c) return null
                  return (
                    <div key={id} className={cn("flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs", id === activeId ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:bg-background/60")}>
                      <button type="button" className="flex items-center gap-1.5" onClick={() => open(id, false)}>
                        <span className="max-w-24 truncate">{fanLabel(c)}</span>
                        {c.unread > 0 && <span className="size-1.5 rounded-full bg-brand" />}
                      </button>
                      <button type="button" aria-label="Close tab" onClick={() => {
                        const rest = openTabs.filter((t) => t !== id)
                        setOpenTabs(rest)
                        if (id === activeId && rest.length) open(rest[rest.length - 1], false)
                      }}><X className="size-3" /></button>
                    </div>
                  )
                })}
              </div>
            )}
            {/* Chat header */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2 md:px-4">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <Button variant="ghost" size="icon" className="size-8 shrink-0 md:hidden" aria-label="Back" onClick={() => setMobileChat(false)}><X className="size-4" /></Button>
                {!showList && <SidebarTrigger className="hidden size-8 shrink-0 md:inline-flex" />}
                <Tooltip><TooltipTrigger asChild>
                  <Button variant={showList ? "secondary" : "ghost"} size="icon" className="hidden size-8 shrink-0 md:inline-flex"
                    aria-label={showList ? "Hide conversation list" : "Show conversation list"}
                    onClick={() => updateLayout((p) => ({ showList: !p.showList }))}>
                    {showList ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
                  </Button>
                </TooltipTrigger><TooltipContent>{showList ? "Hide conversation list" : "Show conversation list"}</TooltipContent></Tooltip>
                <div role="button" tabIndex={0} onClick={openProfile} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") openProfile() }} title={`Chatting as ${active.creatorName}`}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left xl:cursor-default">
                  <Avatar className="size-9 shrink-0">
                    {active.fanAvatarUrl && <AvatarImage src={active.fanAvatarUrl} alt="" />}
                    <AvatarFallback className="text-xs font-semibold">{initials(fanLabel(active))}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold tracking-tight">{fanLabel(active)}</span>
                      {showHeaderMeta && active.creatorName && (
                        <span className="hidden max-w-28 shrink-0 truncate whitespace-nowrap rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground sm:inline-block">
                          {active.creatorName}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                      {active.fanHandle && <span className="truncate">@{active.fanHandle}</span>}
                      {whoReplies(active) && <span className="truncate font-medium text-brand">· {whoReplies(active)} is replying…</span>}
                      {showHeaderMeta && active.lawn?.tz && localTime(active.lawn.tz) && (
                        <span className="hidden shrink-0 sm:inline">{active.lawn.country ? `${active.lawn.country.replace(/ \(.*\)/, "")} · ` : ""}{localTime(active.lawn.tz)} local</span>
                      )}
                      {active.online ? (
                        <span className="flex shrink-0 items-center gap-1"><span className="size-1.5 rounded-full bg-emerald-500" />Available now</span>
                      ) : showHeaderMeta && active.lastSeenAt ? (
                        <span className="hidden shrink-0 sm:inline">Seen {ago(active.lastSeenAt)} ago</span>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <Tooltip><TooltipTrigger asChild>
                  <Button variant={find !== null ? "secondary" : "ghost"} size="icon" className="size-8" aria-label="Find in chat"
                    onClick={() => setFind(find === null ? "" : null)}>
                    <Search className="size-4" />
                  </Button>
                </TooltipTrigger><TooltipContent>Find in chat</TooltipContent></Tooltip>
                <Tooltip><TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" className="relative size-8" aria-label="Bot settings" onClick={() => setBotSheet(true)}>
                    <Bot className={cn("size-4", active.automationPaused && "text-amber-600 dark:text-amber-300")} />
                    <span className={cn("absolute top-1.5 right-1.5 size-1.5 rounded-full ring-2 ring-background", active.automationPaused ? "bg-amber-500" : "bg-emerald-500")} />
                  </Button>
                </TooltipTrigger><TooltipContent>{active.automationPaused ? "Bot paused" : "Bot on"}</TooltipContent></Tooltip>
                <Tooltip><TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-8" aria-label={active.tags.includes("Muted") ? "Unmute" : "Mute"}
                    onClick={() => patch({ tags: active.tags.includes("Muted") ? active.tags.filter((t) => t !== "Muted") : [...active.tags, "Muted"] })}>
                    {active.tags.includes("Muted") ? <BellOff className="size-4 text-muted-foreground" /> : <Bell className="size-4" />}
                  </Button>
                </TooltipTrigger><TooltipContent>{active.tags.includes("Muted") ? "Unmute notifications" : "Mute notifications"}</TooltipContent></Tooltip>
                <Tooltip><TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-8" aria-label="Favorite"
                    onClick={() => patch({ tags: active.tags.includes("Favorite") ? active.tags.filter((t) => t !== "Favorite") : [...active.tags, "Favorite"] })}>
                    <Star className={cn("size-4", active.tags.includes("Favorite") && "fill-amber-400 text-amber-400")} />
                  </Button>
                </TooltipTrigger><TooltipContent>{active.tags.includes("Favorite") ? "Remove from favorites" : "Add to favorites"}</TooltipContent></Tooltip>
                <Popover>
                  <Tooltip><TooltipTrigger asChild>
                    <PopoverTrigger asChild>
                      <Button variant="ghost" size="icon" className="size-8" aria-label="Chat display settings">
                        <SlidersHorizontal className="size-4" />
                      </Button>
                    </PopoverTrigger>
                  </TooltipTrigger><TooltipContent>Display &amp; chat settings</TooltipContent></Tooltip>
                  <PopoverContent align="end" className="w-72 space-y-3 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">Display &amp; Chat</span>
                      <button type="button" className="text-[11px] text-muted-foreground hover:text-foreground"
                        onClick={() => updateLayout({
                          density: DEFAULT_LAYOUT.density, fontSize: DEFAULT_LAYOUT.fontSize, timestamps: DEFAULT_LAYOUT.timestamps,
                          listWidth: DEFAULT_LAYOUT.listWidth, fanWidth: DEFAULT_LAYOUT.fanWidth, showCreatorRail: DEFAULT_LAYOUT.showCreatorRail,
                          showQuickEmoji: DEFAULT_LAYOUT.showQuickEmoji, sendOnEnter: DEFAULT_LAYOUT.sendOnEnter,
                          autoFocusComposer: DEFAULT_LAYOUT.autoFocusComposer, showOpenTabs: DEFAULT_LAYOUT.showOpenTabs,
                          showHeaderMeta: DEFAULT_LAYOUT.showHeaderMeta, showListMeta: DEFAULT_LAYOUT.showListMeta,
                          soundEnabled: DEFAULT_LAYOUT.soundEnabled, guardEnabled: DEFAULT_LAYOUT.guardEnabled, guardBlock: DEFAULT_LAYOUT.guardBlock,
                        })}>Reset</button>
                    </div>
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-muted-foreground">Density</div>
                      <div className="grid grid-cols-2 gap-1">
                        {(["compact", "comfortable"] as const).map((v) => (
                          <button key={v} type="button" onClick={() => updateLayout({ density: v })}
                            className={cn("rounded-md border py-1 capitalize", density === v ? "border-foreground bg-muted font-medium" : "text-muted-foreground hover:bg-muted/50")}>{v}</button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-muted-foreground">Message text size</div>
                      <div className="grid grid-cols-3 gap-1">
                        {([["sm", "Small"], ["md", "Default"], ["lg", "Large"]] as const).map(([v, label]) => (
                          <button key={v} type="button" onClick={() => updateLayout({ fontSize: v })}
                            className={cn("rounded-md border py-1", fontSize === v ? "border-foreground bg-muted font-medium" : "text-muted-foreground hover:bg-muted/50")}>{label}</button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-muted-foreground">Timestamps</div>
                      <div className="grid grid-cols-2 gap-1">
                        {([["always", "Always"], ["hover", "On hover"]] as const).map(([v, label]) => (
                          <button key={v} type="button" onClick={() => updateLayout({ timestamps: v })}
                            className={cn("rounded-md border py-1", timestamps === v ? "border-foreground bg-muted font-medium" : "text-muted-foreground hover:bg-muted/50")}>{label}</button>
                        ))}
                      </div>
                    </div>
                    <div className="hidden space-y-1.5 md:block">
                      <div className="text-[11px] font-medium text-muted-foreground">Inbox list width</div>
                      <div className="grid grid-cols-3 gap-1">
                        {([["narrow", "Narrow"], ["default", "Default"], ["wide", "Wide"]] as const).map(([v, label]) => (
                          <button key={v} type="button" onClick={() => updateLayout({ listWidth: v })}
                            className={cn("rounded-md border py-1", listWidth === v ? "border-foreground bg-muted font-medium" : "text-muted-foreground hover:bg-muted/50")}>{label}</button>
                        ))}
                      </div>
                    </div>
                    <div className="hidden space-y-1.5 xl:block">
                      <div className="text-[11px] font-medium text-muted-foreground">Fan panel width</div>
                      <div className="grid grid-cols-3 gap-1">
                        {([["narrow", "Narrow"], ["default", "Default"], ["wide", "Wide"]] as const).map(([v, label]) => (
                          <button key={v} type="button" onClick={() => updateLayout({ fanWidth: v })}
                            className={cn("rounded-md border py-1", fanWidth === v ? "border-foreground bg-muted font-medium" : "text-muted-foreground hover:bg-muted/50")}>{label}</button>
                        ))}
                      </div>
                    </div>
                    <Separator />
                    <div className="space-y-1.5">
                      {([
                        ["showCreatorRail", "Show creator rail", showCreatorRail],
                        ["showOpenTabs", "Show open chat tabs", showOpenTabs],
                        ["showHeaderMeta", "Show header badges & time", showHeaderMeta],
                        ["showListMeta", "Show list spend & tags", showListMeta],
                        ["showQuickEmoji", "Show quick emoji bar", showQuickEmoji],
                        ["sendOnEnter", "Enter to send (else Cmd/Ctrl+Enter)", sendOnEnter],
                        ["autoFocusComposer", "Auto-focus composer", autoFocusComposer],
                        ["soundEnabled", "New message chime", soundEnabled],
                        ["guardEnabled", "Message Guard warnings", guardEnabled],
                        ["guardBlock", "Block risky messages", guardBlock],
                      ] as const).map(([key, label, val]) => (
                        <label key={key} className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-1 py-0.5 hover:bg-muted/50">
                          <span>{label}</span>
                          <input type="checkbox" className="accent-brand" checked={val}
                            onChange={(e) => updateLayout({ [key]: e.target.checked })} />
                        </label>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
                <Button variant="ghost" size="icon" className="size-8 xl:hidden" aria-label="Fan profile" onClick={openProfile}><UserRound className="size-4" /></Button>
                <div className="mx-1 hidden h-4 w-px bg-border xl:block" />
                <Tooltip><TooltipTrigger asChild>
                  <Button variant={showFan ? "secondary" : "ghost"} size="icon" className="hidden size-8 xl:inline-flex" aria-label="Toggle fan panel"
                    onClick={() => updateLayout((p) => ({ showFan: !p.showFan }))}><PanelRight className="size-4" /></Button>
                </TooltipTrigger><TooltipContent>{showFan ? "Hide fan panel" : "Show fan panel"}</TooltipContent></Tooltip>
              </div>
            </div>

            {/* Bot settings: bottom sheet on phones, dialog on bigger screens */}
            {(() => {
              const title = <><Bot className="size-5" /> Bot for {fanLabel(active)}</>
              const desc = active.automationPaused
                ? `Bot paused${active.pausedUntil ? ` until ${new Date(active.pausedUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}${active.pauseReason ? ` · ${active.pauseReason}` : ""}`
                : "Bot is replying in this chat."
              const actions = (
                <div className="grid gap-2">
                  {active.automationPaused && (
                    <Button onClick={() => { patch({ automationPaused: false }, "Bot resumed for this chat"); setBotSheet(false) }}>Resume bot</Button>
                  )}
                  {PAUSE_OPTIONS.map((o) => (
                    <Button key={o.value} variant="outline" className="justify-start" onClick={() => {
                      patch({ automationPaused: true, pauseMinutes: o.minutes }, `Bot paused ${o.minutes ? `for ${o.short}` : "until you resume it"}`)
                      setBotSheet(false)
                    }}>{o.label}</Button>
                  ))}
                </div>
              )
              return isPhone ? (
                <Sheet open={botSheet} onOpenChange={setBotSheet}>
                  <SheetContent side="bottom" className="rounded-t-2xl pb-6">
                    <SheetHeader>
                      <SheetTitle className="flex items-center gap-2">{title}</SheetTitle>
                      <SheetDescription>{desc}</SheetDescription>
                    </SheetHeader>
                    <div className="px-4">{actions}</div>
                  </SheetContent>
                </Sheet>
              ) : (
                <Dialog open={botSheet} onOpenChange={setBotSheet}>
                  <DialogContent className="sm:max-w-md">
                    <DialogTitle className="flex items-center gap-2">{title}</DialogTitle>
                    <p className="-mt-2 text-sm text-muted-foreground">{desc}</p>
                    {actions}
                  </DialogContent>
                </Dialog>
              )
            })()}

            {/* Small screens (or when the side panel is collapsed): fan summary on top of the messages */}
            <div className={cn(showFan && "xl:hidden", infoClosed && memory?.aiEnabled && (memory.summary || memory.status === "building" || memory.updating) && "hidden")}>
              <FanSummaryBar name={fanLabel(active)} avatarUrl={active.fanAvatarUrl} insights={active.insights ?? null}
                totalSpendCents={active.totalSpendCents} tags={active.tags} onOpen={() => setProfileSheet(true)} />
            </div>

            {find !== null && (
              <div className="flex items-center gap-2 border-b px-4 py-2">
                <Search className="size-4 text-muted-foreground" />
                <Input autoFocus placeholder="Find in this chat…" className="h-8" value={find} onChange={(e) => setFind(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Escape") setFind(null) }} />
                <span className="shrink-0 text-xs text-muted-foreground">
                  {find.trim() ? `${msgs.filter((m) => m.text.toLowerCase().includes(find.trim().toLowerCase())).length} found` : ""}
                </span>
                <Button variant="ghost" size="icon" className="size-8" aria-label="Close find" onClick={() => setFind(null)}><X /></Button>
              </div>
            )}

            {memory?.aiEnabled && (memory.summary || memory.status === "building" || memory.updating) && (
              // AI summary of the fan; hidden on xl+ when the side panel is open (since AI memory is shown there).
              <button type="button" onClick={toggleInfo} title={infoClosed ? "Show fan info" : "Hide fan info"} className={cn("flex w-full items-start gap-2 border-b bg-brand/5 px-4 py-2 text-left text-xs", showFan && !memory.updating && "xl:hidden")}>
                <Sparkles className="mt-0.5 size-3.5 shrink-0 text-brand" />
                <div className={cn("min-w-0 flex-1", infoClosed && "truncate")}>
                  {memory.updating && <span className="mr-1 inline-flex items-center gap-1 text-muted-foreground"><Loader2 className="size-3 animate-spin" />{memory.summary ? "Updating…" : "AI is reading this chat…"}</span>}
                  {memory.summary && <span>{memory.summary}</span>}
                  {memory.activeHours && <span className="text-muted-foreground"> · Usually active {memory.activeHours}</span>}
                  {memory.facts.warnings && !infoClosed && <div className="mt-0.5 text-amber-700 dark:text-amber-300">⚠ {memory.facts.warnings}</div>}
                </div>
                <ChevronDown className={cn("mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform", !infoClosed && "rotate-180")} />
              </button>
            )}
            {warning && (
              <div className="flex items-center gap-2 border-b bg-amber-500/10 px-4 py-2 text-xs text-amber-700 dark:text-amber-300">
                <AlertTriangle className="size-3.5" /> {warning}
              </div>
            )}

            <ScrollArea className="min-h-0 flex-1 bg-muted/20">
              <div className={cn("flex flex-col", density === "compact" ? "gap-1.5 p-3" : "gap-3 p-4")}>
                {msgs.length > 0 && !find?.trim() && (
                  <div ref={topRef} className="flex h-6 items-center justify-center text-xs text-muted-foreground">
                    {loadingOlder ? <Loader2 className="size-4 animate-spin" /> : hasOlder ? "" : "Start of conversation"}
                  </div>
                )}
                {loadingChat && msgs.length === 0 && <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />}
                {!loadingChat && msgs.length === 0 && <p className="text-center text-sm text-muted-foreground">No messages yet.</p>}
                {(find?.trim() ? msgs.filter((m) => m.text.toLowerCase().includes(find.trim().toLowerCase())) : msgs).map((m, i, arr) => {
                  const mine = m.sender !== "fan"
                  // Tips show as a centered line, like Infloww ("$ Fan tipped $5").
                  const tipLine = m.tipCents > 0 && (
                    <div className="mx-auto flex items-center gap-1 rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">
                      <DollarSign className="size-3" />{mine ? "You" : fanLabel(active)} tipped <span className="font-medium text-money">{money(m.tipCents)}</span> · {clock(m.createdAt)}
                    </div>
                  )
                  if (tipLine && !m.text && !m.mediaCount && !m.gifUrl) return <div key={m.id} className="flex">{tipLine}</div>
                  // Fan avatar next to the last message of a run from the fan.
                  const lastOfRun = !mine && (arr[i + 1]?.sender !== "fan")
                  return (
                    <div key={m.id} className={cn("group flex max-w-[80%] items-end gap-2", mine ? "ml-auto flex-row-reverse" : "")}>
                    {!mine && (
                      <Avatar className={cn("size-7 shrink-0", !lastOfRun && "invisible")}>
                        {active.fanAvatarUrl && <AvatarImage src={active.fanAvatarUrl} alt="" />}
                        <AvatarFallback className="text-[10px]">{initials(fanLabel(active))}</AvatarFallback>
                      </Avatar>
                    )}
                    <div className={cn("flex min-w-0 flex-col gap-1", mine ? "items-end" : "items-start")}>
                      {m.mediaCount > 0 && activeId && <MessageMedia path={`${base}/conversations/${activeId}/messages/${m.id}/media`} count={m.mediaCount} onOpenImage={setPreviewUrl} />}
                      {m.gifUrl && (
                        <button type="button" onClick={() => setPreviewUrl(m.gifUrl)} className="cursor-zoom-in text-left">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={m.gifUrl} alt="GIF" loading="lazy" className="max-h-48 rounded-xl" />
                        </button>
                      )}
                      {m.text && (
                        <div className="flex gap-2 text-[11px] text-muted-foreground opacity-60 hover:opacity-100">
                          {m.sender === "fan" && (
                            <button type="button" onClick={() => setQuote(m.text)}><Reply className="inline size-3" /> Reply</button>
                          )}
                          <button type="button" onClick={() => void translateMsg(m)}>
                            <Languages className="inline size-3" /> {translated[m.id] ? "Hide translation" : "Translate"}
                          </button>
                          <button type="button" onClick={() => { navigator.clipboard?.writeText(m.text).then(() => toast("Copied"), () => toast.error("Could not copy")) }}>
                            <Copy className="inline size-3" /> Copy
                          </button>
                        </div>
                      )}
                      {m.text && (
                        <div className={cn("whitespace-pre-wrap rounded-2xl",
                          density === "compact" ? "px-3 py-1.5" : "px-3.5 py-2",
                          fontSize === "sm" ? "text-xs" : fontSize === "lg" ? "text-[15px]" : "text-sm",
                          mine ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm border bg-background",
                          m.sender === "bot" && "border border-brand/30 bg-brand/10 text-foreground")}>
                          {m.text}
                          {translated[m.id] && <div className="mt-1.5 border-t border-current/20 pt-1.5 text-xs italic opacity-80">{translated[m.id]}</div>}
                        </div>
                      )}
                      {m.priceCents > 0 && (
                        <Badge variant="outline" className={cn("text-xs", m.unlocked ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>
                          Pay-to-view {money(m.priceCents)} · {m.unlocked ? "Unlocked" : "Not unlocked"}
                        </Badge>
                      )}
                      {tipLine}
                      <span className={cn("flex items-center gap-1 text-[11px] text-muted-foreground transition-opacity",
                        timestamps === "hover" && "opacity-0 group-hover:opacity-100")}>
                        {m.sender === "bot" && <><Bot className="size-3" /> Bot ·</>}
                        {m.sender === "chatter" && m.sentByName && <>{m.sentByName} ·</>}
                        {clock(m.createdAt)}
                        {mine && <CheckCheck className="size-3.5 text-sky-500" aria-label="Sent" />}
                      </span>
                    </div>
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
                    <button key={s.id} className="flex w-full items-start gap-3 px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => setText(fillScript(s.body))}>
                      <code className="text-xs font-semibold">{s.shortcut}</code>
                      <span className="flex-1 truncate text-muted-foreground">{s.body}</span>
                      {s.category && <Badge variant="outline">{s.category}</Badge>}
                    </button>
                  ))}
                </div>
              )}
              {quote && (
                <div className="mb-2 flex items-center gap-2 rounded-md border-l-2 border-brand bg-muted px-2 py-1 text-xs text-muted-foreground">
                  <span className="flex-1 truncate">Replying to: {quote}</span>
                  <button type="button" aria-label="Cancel reply" onClick={() => setQuote("")}><X className="size-3.5" /></button>
                </div>
              )}
              {/* Quick emoji row + Scripts (Infloww-style) */}
              <div className="mb-2 flex items-center gap-0.5">
                {showQuickEmoji && EMOJI_GROUPS[0].items.slice(0, 7).map(([em]) => (
                  <button key={em} type="button" className="rounded-md p-1 text-base hover:bg-muted" onClick={() => insertEmoji(em)}>{em}</button>
                ))}
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="secondary" size="sm" className="ml-auto h-7 gap-1.5 text-xs"><FileText className="size-3.5" />Scripts</Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-80 p-1">
                    {scripts.length === 0 && <p className="p-3 text-center text-xs text-muted-foreground">No scripts yet. Add them in Settings.</p>}
                    <div className="max-h-72 overflow-y-auto">
                      {scripts.map((sc) => (
                        <button key={sc.id} type="button" className="flex w-full flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-muted" onClick={() => setText(fillScript(sc.body))}>
                          <span className="flex w-full items-center gap-2 text-xs"><code className="font-semibold">{sc.shortcut}</code>
                            {sc.category && <Badge variant="outline" className="h-4 px-1 text-[10px]">{sc.category}</Badge>}
                            {sc.priceCents > 0 && <span className="ml-auto font-data text-money">{money(sc.priceCents)}</span>}</span>
                          <span className="line-clamp-2 text-xs text-muted-foreground">{sc.body}</span>
                        </button>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
              {(pend || pendGif) && (
                <div className="mb-2 flex flex-wrap items-center gap-2.5 rounded-lg border bg-muted/40 px-2 py-2">
                  <div className="flex -space-x-2">
                    {pendGif && /* eslint-disable-next-line @next/next/no-img-element */ <img src={pendGif.url} alt={pendGif.title || "GIF"} className="h-14 w-20 rounded-md object-cover" />}
                    {pend?.kind === "file" && (pend.file.type.startsWith("audio/")
                      ? <audio src={pend.url} controls className="h-9 w-52 max-w-full" />
                      : pend.file.type.startsWith("video/")
                      ? <video src={pend.url} className="size-14 rounded-md object-cover" muted />
                      : /* eslint-disable-next-line @next/next/no-img-element */ <img src={pend.url} alt="Selected" className="size-14 rounded-md object-cover" />)}
                    {pend?.kind === "vault" && pend.items.slice(0, 4).map((i) => (
                      i.mediaType === "audio"
                        ? <div key={i.id} className="flex size-14 items-center justify-center rounded-md border bg-background"><Mic className="size-5 text-muted-foreground" /></div>
                        : i.mediaType === "video" && !i.fv
                        ? <video key={i.id} src={i.url} className="size-14 rounded-md border object-cover" muted />
                        : /* eslint-disable-next-line @next/next/no-img-element */ <img key={i.id} src={i.url} alt="" className="size-14 rounded-md border object-cover" />
                    ))}
                  </div>
                  <span className="min-w-[120px] flex-1 text-[13px] text-muted-foreground">
                    {pendGif ? "GIF ready. Your text is optional."
                      : pend?.kind === "file" ? `${pend.file.type.startsWith("audio/") ? "Voice / audio" : pend.file.type.startsWith("video/") ? "Video" : "Photo"} ready. Your text goes with it.`
                      : `${pend?.kind === "vault" && pend.items.length > 1 ? `${pend.items.length} items` : "Media"} from Vault ready. Your text goes with it.`}
                  </span>
                  {pend && (
                    <label className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                      Pay-to-view $
                      <Input className="h-8 w-20 px-2 text-sm" inputMode="decimal" placeholder="free" maxLength={8} value={pendPrice}
                        onChange={(e) => setPendPrice(e.target.value.replace(/[^\d.]/g, ""))} />
                    </label>
                  )}
                  <Button variant="ghost" size="icon" className="size-8" aria-label="Remove attachment" onClick={clearPending}><X className="size-4" /></Button>
                </div>
              )}
              {guardHits.length > 0 && (
                <div className="mb-2 flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-200">
                  <ShieldAlert className="size-3.5 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <strong>Message Guard:</strong> risky word{guardHits.length > 1 ? "s" : ""} detected ({guardHits.join(", ")}).{guardBlock ? " Sending is blocked." : ""}
                  </span>
                </div>
              )}
              <Textarea
                ref={inRef}
                placeholder="Type a message… use / for scripts"
                className="min-h-16 resize-none"
                maxLength={4000}
                value={text}
                onChange={(e) => {
                  setText(e.target.value)
                  // Tell teammates I am replying (every ~4s while typing).
                  if (e.target.value && active && Date.now() - typedAtRef.current > 4000) {
                    typedAtRef.current = Date.now()
                    void api(`${base}/conversations/${active.id}/typing`, { method: "POST" }).catch(() => {})
                  }
                }}
                onKeyDown={(e) => {
                  // "/" shortcut open: Enter or Tab drops in the first matching script instead of sending.
                  if (scriptMatches.length > 0 && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey))) { e.preventDefault(); setText(fillScript(scriptMatches[0].body)); return }
                  if (sendOnEnter && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send() }
                  else if (!sendOnEnter && e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send() }
                }}
              />
              <div className="mt-2 flex items-center gap-1">
                <Popover>
                  <PopoverTrigger asChild><Button variant="ghost" size="icon" aria-label="Emoji"><Smile /></Button></PopoverTrigger>
                  <PopoverContent align="start" className="w-72 p-2">
                    <Input placeholder="Search emoji…" className="mb-2 h-8 text-xs" value={emojiQ} onChange={(e) => setEmojiQ(e.target.value)} />
                    {!emojiQ.trim() && (
                      <div className="mb-2 flex gap-1">
                        {EMOJI_GROUPS.map((g, i) => (
                          <button key={g.label} type="button" onClick={() => setEmojiGroup(i)}
                            className={cn("rounded-md px-2 py-0.5 text-[11px]", i === emojiGroup ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground")}>{g.label}</button>
                        ))}
                      </div>
                    )}
                    <div className="grid max-h-48 grid-cols-8 gap-1 overflow-y-auto">
                      {(emojiQ.trim()
                        ? EMOJI_GROUPS.flatMap((g) => g.items).filter(([ch, k]) => k.includes(emojiQ.trim().toLowerCase()) || ch.includes(emojiQ.trim()))
                        : EMOJI_GROUPS[emojiGroup].items
                      ).map(([em]) => (
                        <button key={em} type="button" className="rounded p-1 text-lg hover:bg-muted" onClick={() => insertEmoji(em)}>{em}</button>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
                <Tooltip><TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label="Attach from Vault" onClick={() => setVaultOpen(true)}><ImageIcon /></Button>
                </TooltipTrigger><TooltipContent>Attach from Vault (PPV)</TooltipContent></Tooltip>
                <input ref={fileRef} type="file" hidden accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,audio/mpeg,audio/mp4,audio/wav,audio/ogg,audio/webm,.mp3,.m4a,.wav,.ogg,.webm"
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) pickFile(f) }} />
                <Tooltip><TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label="Attach file" onClick={() => fileRef.current?.click()}><Paperclip /></Button>
                </TooltipTrigger><TooltipContent>Attach photo, video, or audio</TooltipContent></Tooltip>
                <Tooltip><TooltipTrigger asChild>
                  <Button variant={recording ? "destructive" : "ghost"} size="icon" aria-label={recording ? "Stop recording" : "Record voice note"}
                    onClick={() => void startRecording()}>
                    {recording ? <Square className="size-4 fill-current" /> : <Mic />}
                  </Button>
                </TooltipTrigger><TooltipContent>{recording ? "Stop & attach voice note" : "Record voice note"}</TooltipContent></Tooltip>
                {recording && (
                  <div className="flex items-center gap-1.5 rounded-md bg-destructive/10 px-2 py-1 text-xs font-medium text-destructive">
                    <span className="size-2 animate-pulse rounded-full bg-destructive" />
                    <span className="font-data">{Math.floor(recSec / 60)}:{String(recSec % 60).padStart(2, "0")}</span>
                    <button type="button" className="ml-1 underline" onClick={() => stopRecording(true)}>Cancel</button>
                  </div>
                )}
                <Popover open={gifOpen} onOpenChange={setGifOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="Send GIF" title="Send GIF">
                      <span className="rounded border px-1 text-[10px] font-bold leading-4">GIF</span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-72 p-2">
                    <Input
                      autoFocus
                      placeholder="Search GIFs…"
                      className="mb-2 h-8 text-xs"
                      value={gifQuery}
                      onChange={(e) => setGifQuery(e.target.value)}
                    />
                    <div className="mb-2 flex flex-wrap gap-1">
                      {GIF_TAGS.map((t) => (
                        <button key={t} type="button" onClick={() => setGifQuery(t)}
                          className={cn("rounded-full border px-2 py-0.5 text-[11px]", gifQuery === t ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground")}>{t}</button>
                      ))}
                    </div>
                    <div className="grid max-h-60 grid-cols-2 gap-1.5 overflow-y-auto">
                      {gifLoading && <Loader2 className="col-span-2 mx-auto my-6 size-4 animate-spin text-muted-foreground" />}
                      {!gifLoading && gifs.length === 0 && (
                        <p className="col-span-2 py-6 text-center text-xs text-muted-foreground">No GIFs found.</p>
                      )}
                      {!gifLoading && gifs.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          disabled={sending}
                          onClick={() => { setGifOpen(false); clearPending(); setPendGif(g) }}
                          className="overflow-hidden rounded-md border bg-muted/40 hover:opacity-90"
                          title={g.title || "Attach GIF"}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={g.url} alt={g.title || "GIF"} loading="lazy" className="h-24 w-full object-cover" />
                        </button>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
                <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon" onClick={() => setText("/")}><Sparkles /></Button></TooltipTrigger><TooltipContent>Scripts</TooltipContent></Tooltip>
                {memory?.aiEnabled && <Popover open={ideasOpen} onOpenChange={setIdeasOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="Suggest a reply" onClick={(e) => { e.preventDefault(); void loadIdeas() }} disabled={ideasLoading}>
                      {ideasLoading ? <Loader2 className="animate-spin" /> : <Lightbulb />}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" side="top" className="w-80 p-2">
                    <div className="mb-1.5 flex items-center justify-between">
                      <p className="text-xs text-muted-foreground">AI reply ideas · pick one to edit, then Send</p>
                      <button type="button" className="text-xs text-brand hover:underline disabled:opacity-50" disabled={ideasLoading} onClick={() => void loadIdeas()}>Again</button>
                    </div>
                    <div className="mb-2 flex flex-wrap gap-1">
                      {IDEA_TYPES.map(([v, label]) => (
                        <button key={v} type="button" disabled={ideasLoading} onClick={() => void loadIdeas(v)}
                          className={cn("rounded-full border px-2 py-0.5 text-[11px] disabled:opacity-50", ideaType === v ? "border-brand bg-brand/10 text-foreground" : "text-muted-foreground hover:text-foreground")}>{label}</button>
                      ))}
                    </div>
                    {ideasLoading ? (
                      <p className="flex items-center gap-2 p-2 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" /> Thinking…</p>
                    ) : (
                      <div className="flex flex-col gap-1">
                        {ideas.map((t, i) => (
                          <button key={i} type="button" className="rounded-md border px-2 py-1.5 text-left text-sm hover:bg-muted" onClick={() => { setText(t); setIdeasOpen(false) }}>{t}</button>
                        ))}
                      </div>
                    )}
                  </PopoverContent>
                </Popover>}
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="Translate draft" disabled={!text.trim() || translating}>
                      {translating ? <Loader2 className="animate-spin" /> : <Languages />}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-56 p-2">
                    <p className="mb-1.5 text-xs text-muted-foreground">Translate your draft into:</p>
                    <div className="grid grid-cols-2 gap-1">
                      {LANGS.map(([n, code]) => (
                        <button key={code} type="button" className="rounded-md px-2 py-1 text-left text-xs hover:bg-muted" onClick={() => void translateDraft(code)}>{n}</button>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
                <span className="ml-2 hidden text-xs text-muted-foreground md:inline">
                  {sendOnEnter ? "Enter to send · Shift+Enter for new line" : "Cmd/Ctrl+Enter to send · Enter for new line"}
                </span>
                <Button className="ml-auto bg-brand text-brand-foreground hover:bg-brand/90" onClick={() => send()} disabled={sending || (!text.trim() && !pend && !pendGif)}>
                  {sending ? <Loader2 className="animate-spin" /> : <Send />} {sending && pend?.kind === "file" ? "Uploading…" : "Send"}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>

      {active && vaultOpen && (
        <VaultPickDialog base={base} conv={active} ladder={ladder} prior={prior} onClose={() => setVaultOpen(false)}
          onPick={(items) => {
            clearPending()
            const sum = items.reduce((t, i) => t + i.priceCents, 0)
            setPend({ kind: "vault", items })
            setPendPrice(sum ? String(sum / 100) : "")
            setVaultOpen(false)
          }} />
      )}
      {showFan && active && <FanPanel key={active.id} conv={active} msgs={msgs} onPatch={patch} memory={memory} onMemory={setMemory} panelTab={panelTab} onPanelTabChange={setPanelTab} width={fanWidth} />}
      {active && <FanPanel key={`sheet-${active.id}`} conv={active} msgs={msgs} onPatch={patch} memory={memory} onMemory={setMemory} panelTab={panelTab} onPanelTabChange={setPanelTab} width={fanWidth} sheet open={profileSheet} onOpenChange={setProfileSheet} />}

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

function FanPanel({ conv, msgs, onPatch, memory, onMemory, panelTab, onPanelTabChange, width = "default", sheet, open, onOpenChange }: {
  conv: Conv; msgs: Msg[]; onPatch: (body: Record<string, unknown>, ok?: string) => void
  memory: FanMemory | null; onMemory: (m: FanMemory) => void
  panelTab: PanelTab; onPanelTabChange: (t: PanelTab) => void; width?: PanelWidth
  sheet?: boolean; open?: boolean; onOpenChange?: (o: boolean) => void
}) {
  const setPanelTab = onPanelTabChange
  // Sales tab: PPV and tips found in this chat's history, newest first.
  const sales = msgs.filter((m) => m.priceCents > 0 || m.tipCents > 0).slice().reverse()
  // Everything we sent with media (free or paid), newest first, so a chatter doesn't repeat content.
  const sentMedia = msgs.filter((m) => m.sender !== "fan" && m.mediaCount > 0).slice().reverse().slice(0, 30)
  const [addingTag, setAddingTag] = useState(false)
  const [newTag, setNewTag] = useState("")
  const [notes, setNotes] = useState(conv.notes)
  // The creator's note about this fan lives on Fanvue: load it when the Notes tab opens, save it back on request.
  const { workspace: fvWs } = useWorkspace()
  const [fvNotes, setFvNotes] = useState<string | null>(null)
  const [fvSaved, setFvSaved] = useState("")
  const [fvError, setFvError] = useState("")
  useEffect(() => {
    if (panelTab !== "notes") return
    setFvNotes(null); setFvError("")
    api<{ notes: string }>(`/w/${fvWs.slug}/conversations/${conv.id}/fanvue-notes`)
      .then((d) => { setFvNotes(d.notes); setFvSaved(d.notes) })
      .catch((e) => setFvError(e instanceof Error ? e.message : "Could not load the Fanvue note"))
  }, [panelTab, conv.id, fvWs.slug])
  async function saveFvNotes() {
    try {
      await api(`/w/${fvWs.slug}/conversations/${conv.id}/fanvue-notes`, { method: "PUT", body: { notes: fvNotes ?? "" } })
      setFvSaved(fvNotes ?? "")
      toast.success("Note saved to Fanvue")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the note")
    }
  }
  const emptyLawn: Lawn = { location: "", age: "", work: "", name: "", birthday: "", country: "", tz: "" }
  const [lawn, setLawn] = useState<Lawn>({ ...emptyLawn, ...conv.lawn })
  const lawnChanged = JSON.stringify(lawn) !== JSON.stringify({ ...emptyLawn, ...conv.lawn })

  function submitTag() {
    const clean = newTag.trim()
    if (clean && !conv.tags.includes(clean)) onPatch({ tags: [...conv.tags, clean] })
    setNewTag("")
    setAddingTag(false)
  }

  const Body = (
    <>
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-5 p-4">
          <div className={cn("flex flex-col gap-2", sheet ? "items-center text-center" : "items-start")}>
            {sheet && (
              <>
                <Avatar className="size-16">
                  {conv.fanAvatarUrl && <AvatarImage src={conv.fanAvatarUrl} alt="" />}
                  <AvatarFallback className="text-lg">{initials(fanLabel(conv))}</AvatarFallback>
                </Avatar>
                <div className="font-semibold">{fanLabel(conv)}</div>
                {conv.fanHandle && <div className="text-xs text-muted-foreground">@{conv.fanHandle}</div>}
              </>
            )}
            <div className={cn("flex flex-wrap gap-1", sheet && "justify-center")}>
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
          {panelTab === "insights" && <>
          {memory?.aiEnabled && <MemoryCard base={`/w/${fvWs.slug}`} convId={conv.id} memory={memory} onMemory={onMemory} />}
          <SpenderInsights key={conv.id} convId={conv.id} insights={conv.insights ?? null} totalSpendCents={conv.totalSpendCents} topSpender={!!conv.topSpender} />
          <div className="rounded-xl border bg-card p-3 text-sm">
            <div className="mb-2.5 font-semibold">Profile</div>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-muted-foreground"><Cake className="size-3.5" />Birthday</span>
                <Input
                  type="date"
                  className="h-7 w-auto border-0 bg-muted px-2 font-data text-xs shadow-none"
                  value={lawn.birthday ?? ""}
                  onChange={(e) => {
                    const next = { ...lawn, birthday: e.target.value }
                    setLawn(next)
                    onPatch({ lawn: next }, "Birthday saved")
                  }}
                />
              </div>
              {lawn.tz && <div className="flex items-center justify-between gap-2"><span className="text-muted-foreground">{lawn.country || "Local time"}</span><span className="font-data font-medium">{localTime(lawn.tz)}</span></div>}
              {lawn.location && <div className="flex items-center justify-between gap-2"><span className="text-muted-foreground">Location</span><span className="truncate font-medium">{lawn.location}</span></div>}
              {lawn.work && <div className="flex items-center justify-between gap-2"><span className="text-muted-foreground">Work</span><span className="truncate font-medium">{lawn.work}</span></div>}
              {lawn.age && <div className="flex items-center justify-between gap-2"><span className="text-muted-foreground">Age</span><span className="font-data font-medium">{lawn.age}</span></div>}
            </div>
          </div>
          <div className="flex items-center justify-between rounded-xl border px-3 py-2.5 text-sm">
            <span className="text-muted-foreground">Bot</span>
            <span className="font-medium">{conv.automationPaused ? "Paused" : "Active"}</span>
          </div>
          {conv.automationPaused && conv.pauseReason && (
            <p className="text-xs text-muted-foreground">Paused because: {conv.pauseReason}</p>
          )}
          </>}
          {panelTab === "sales" && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border p-3"><div className="text-xs text-muted-foreground">PPV unlocked</div>
                  <div className="font-data font-semibold">{money(sales.filter((m) => m.priceCents > 0 && m.unlocked).reduce((t, m) => t + m.priceCents, 0))}</div></div>
                <div className="rounded-xl border p-3"><div className="text-xs text-muted-foreground">Tips</div>
                  <div className="font-data font-semibold">{money(sales.reduce((t, m) => t + m.tipCents, 0))}</div></div>
              </div>
              {sales.length === 0 && <p className="py-6 text-center text-xs text-muted-foreground">No PPV or tips in this chat yet.</p>}
              {sales.map((m) => (
                <div key={m.id} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                  {m.tipCents > 0 ? <DollarSign className="size-4 text-money" /> : <ImageIcon className="size-4 text-muted-foreground" />}
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{m.tipCents > 0 ? "Tip" : m.vaultTitle || "PPV"}</div>
                    <div className="text-xs text-muted-foreground">{new Date(m.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-data font-medium">{money(m.tipCents || m.priceCents)}</div>
                    {m.priceCents > 0 && !m.tipCents && <div className={cn("text-[11px]", m.unlocked ? "text-emerald-600" : "text-muted-foreground")}>{m.unlocked ? "Unlocked" : "Not bought"}</div>}
                  </div>
                </div>
              ))}
              {sentMedia.length > 0 && <>
                <div className="pt-2 text-xs font-medium text-muted-foreground">Media sent to this fan</div>
                {sentMedia.map((m) => (
                  <div key={m.id} className="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm">
                    <ImageIcon className="size-4 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{m.vaultTitle || `${m.mediaCount} ${m.mediaType || "file"}${m.mediaCount > 1 ? "s" : ""}`}</span>
                    <span className="text-xs text-muted-foreground">{m.priceCents > 0 ? money(m.priceCents) : "Free"} · {new Date(m.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                  </div>
                ))}
              </>}
              <p className="text-[11px] text-muted-foreground">From this chat&apos;s history. Total spend above includes all Fanvue purchases.</p>
            </div>
          )}
          {panelTab === "notes" && <>
          <div>
            <div className="mb-1.5 text-xs text-muted-foreground">Quick tags</div>
            <div className="flex flex-wrap gap-1">
              {PRESET_TAGS.filter((t) => !conv.tags.includes(t)).map((t) => (
                <Badge key={t} variant="outline" className="cursor-pointer text-[11px]" onClick={() => onPatch({ tags: [...conv.tags, t] })}>+ {t}</Badge>
              ))}
            </div>
          </div>
          <Separator />
          <div>
            <div className="mb-2 text-sm font-medium">Profile (LAWN)</div>
            <div className="grid grid-cols-2 gap-2">
              {(["location", "age", "work", "name"] as const).map((k) => (
                <Input key={k} placeholder={k[0].toUpperCase() + k.slice(1)} className="h-8 text-xs" maxLength={80}
                  value={lawn[k]} onChange={(e) => setLawn({ ...lawn, [k]: e.target.value })} />
              ))}
            </div>
            <Select value={lawn.country || ""} onValueChange={(c) => {
              const next = { ...lawn, country: c, tz: COUNTRIES.find(([n]) => n === c)?.[1] ?? "" }
              setLawn(next)
              onPatch({ lawn: next }, "Country saved")
            }}>
              <SelectTrigger size="sm" className="mt-2 h-8 w-full text-xs"><SelectValue placeholder="Country (shows local time)" /></SelectTrigger>
              <SelectContent>{COUNTRIES.map(([n]) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent>
            </Select>
            {lawnChanged && (
              <Button size="sm" variant="secondary" className="mt-2 h-7 text-xs" onClick={() => onPatch({ lawn }, "Profile saved")}>Save profile</Button>
            )}
          </div>
          <Separator />
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-sm font-medium"><StickyNote className="size-4" /> Fanvue notes</div>
            {fvNotes === null
              ? <p className="text-xs text-muted-foreground">{fvError || "Loading from Fanvue…"}</p>
              : <>
                <Textarea placeholder="No Fanvue note for this fan yet…" className="min-h-28" maxLength={5000}
                  value={fvNotes} onChange={(e) => setFvNotes(e.target.value)} />
                {fvNotes !== fvSaved && (
                  <Button size="sm" variant="secondary" className="mt-2 h-7 text-xs" onClick={saveFvNotes}>Save to Fanvue</Button>
                )}
              </>}
          </div>
          <Separator />
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-sm font-medium"><StickyNote className="size-4" /> Team notes</div>
            <Textarea placeholder="Notes for the team about this fan…" className="min-h-24" maxLength={5000}
              value={notes} onChange={(e) => setNotes(e.target.value)} />
            {notes !== conv.notes && (
              <Button size="sm" variant="secondary" className="mt-2 h-7 text-xs" onClick={() => onPatch({ notes }, "Notes saved")}>Save notes</Button>
            )}
          </div>
          </>}
        </div>
      </ScrollArea>
      {/* Infloww-style bottom tabs */}
      <div className="grid shrink-0 grid-cols-3 gap-1 border-t p-1.5">
        {([["insights", "Insights", ScanEye], ["sales", "Sales", Tag], ["notes", "Notes", StickyNote]] as const).map(([v, label, Icon]) => (
          <button key={v} type="button" onClick={() => setPanelTab(v)}
            className={cn("flex flex-col items-center gap-0.5 rounded-lg py-1.5 text-[11px] font-medium transition-colors",
              panelTab === v ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}>
            <Icon className="size-4" />{label}
          </button>
        ))}
      </div>
    </>
  )

  if (sheet) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="bottom" className="h-[85dvh] gap-0 rounded-t-2xl xl:hidden" onOpenAutoFocus={(e) => e.preventDefault()}>
          <SheetHeader className="border-b"><SheetTitle>Fan profile</SheetTitle><SheetDescription className="sr-only">Fan details, tags and notes</SheetDescription></SheetHeader>
          {Body}
        </SheetContent>
      </Sheet>
    )
  }
  const widthCls = width === "narrow" ? "w-72" : width === "wide" ? "w-96" : "w-80"
  return (
    <aside className={cn("hidden shrink-0 flex-col border-l xl:flex", widthCls)}>
      <div className="flex h-[57px] shrink-0 items-center border-b px-4 text-sm font-semibold">Spender insights</div>
      {Body}
    </aside>
  )
}

type FanMemory = {
  summary: string; facts: Record<string, string>; locked: string[]; status: "none" | "building" | "ready" | "failed"
  readCount: number; totalCount: number; updatedAt: string | null; activeHours: string; aiEnabled: boolean; updating?: boolean
}
const MEMORY_FIELDS: [string, string][] = [
  ["name", "Name"], ["location", "Location"], ["age", "Age"], ["work", "Work"], ["family", "Family"],
  ["likes", "Likes"], ["buying", "Buying"], ["warnings", "Warnings"], ["other", "Other"],
]

// AI memory of everything the fan said, kept up to date in the background. A chatter can fix a fact (it is then locked).
function MemoryCard({ base, convId, memory, onMemory }: { base: string; convId: string; memory: FanMemory; onMemory: (m: FanMemory) => void }) {
  const [editing, setEditing] = useState<string | null>(null)
  const [value, setValue] = useState("")
  async function save(key: string) {
    try {
      onMemory(await api<FanMemory>(`${base}/conversations/${convId}/memory`, { method: "PUT", body: { key, value } }))
      setEditing(null)
      // The API rewrites the summary in the background; fetch it again in case the live update is missed.
      setTimeout(() => { api<FanMemory>(`${base}/conversations/${convId}/memory`).then(onMemory).catch(() => {}) }, 10000)
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save") }
  }
  async function rebuild() {
    try {
      onMemory(await api<FanMemory>(`${base}/conversations/${convId}/memory/rebuild`, { method: "POST" }))
      toast("Rebuilding memory from the whole chat")
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not rebuild") }
  }
  const pct = memory.totalCount ? Math.min(100, Math.round((memory.readCount / memory.totalCount) * 100)) : 0
  const filled = MEMORY_FIELDS.filter(([k]) => memory.facts[k])
  return (
    <div className="rounded-xl border bg-card p-3 text-sm">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold">AI memory</span>
        <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => void rebuild()} title="Read the whole chat again">↻ Rebuild</button>
      </div>
      {memory.updating ? (
        <p className="mb-2 flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" /> AI is reading new messages in the background…</p>
      ) : memory.status === "none" ? (
        <p className="text-xs text-muted-foreground">Not read yet. The AI reads a chat when it is opened.</p>
      ) : memory.status === "building" ? (
        <p className="mb-2 text-xs text-muted-foreground">Reading messages… {pct}%</p>
      ) : null}
      {memory.summary && <p className="mb-2 text-xs italic">{memory.summary}</p>}
      {memory.activeHours && <p className="mb-2 text-xs text-muted-foreground">Usually active: {memory.activeHours}</p>}
      <div className="space-y-1.5">
        {(editing ? MEMORY_FIELDS : filled.length ? filled : []).map(([k, label]) => (
          <div key={k} className="flex items-start gap-2">
            <span className="w-16 shrink-0 text-xs text-muted-foreground">{label}</span>
            {editing === k ? (
              <Input autoFocus className="h-6 text-xs" value={value} maxLength={300} onChange={(e) => setValue(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") void save(k); if (e.key === "Escape") setEditing(null) }} onBlur={() => void save(k)} />
            ) : (
              <button type="button" className="min-w-0 flex-1 text-left text-xs hover:underline" title="Click to edit (the AI will keep your version)"
                onClick={() => { setEditing(k); setValue(memory.facts[k] ?? "") }}>
                {memory.facts[k] || <span className="text-muted-foreground">—</span>}
                {memory.locked.includes(k) && <span className="ml-1 text-[10px] text-muted-foreground">(set by team)</span>}
              </button>
            )}
          </div>
        ))}
      </div>
      {!editing && (
        <button type="button" className="mt-2 text-xs text-brand hover:underline" onClick={() => { setEditing("other"); setValue(memory.facts.other ?? "") }}>
          + Add or fix a fact
        </button>
      )}
    </div>
  )
}

type ShiftNote = { id: string; text: string; at: string; author: string }

// Messages / Notifications switch for the conversation list (phones: inside the scroll; md+: below the list).
function ListTabs({ value, onChange, count, className }: {
  value: ListTab; onChange: (v: ListTab) => void; count: number; className?: string
}) {
  return (
    <div className={cn("shrink-0 grid-cols-2 gap-1", className)}>
      <button type="button" onClick={() => onChange("messages")}
        className={cn("flex items-center justify-center gap-1.5 rounded-lg py-1 text-xs font-medium transition-colors md:py-1.5",
          value === "messages" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}>
        <MessageSquare className="size-3.5" />Messages
      </button>
      <button type="button" onClick={() => onChange("notifications")}
        className={cn("flex items-center justify-center gap-1.5 rounded-lg py-1 text-xs font-medium transition-colors md:py-1.5",
          value === "notifications" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}>
        <Bell className="size-3.5" />Notifications
        {count > 0 && <span className="rounded-full bg-brand px-1.5 font-data text-[10px] leading-4 text-brand-foreground">{count}</span>}
      </button>
    </div>
  )
}

// Hand-over notes for the next shift (Ryan: clean up and leave notes before handing over).
function ShiftNotes({ base }: { base: string }) {
  const [openDlg, setOpenDlg] = useState(false)
  const [notes, setNotes] = useState<ShiftNote[] | null>(null)
  const [text, setText] = useState("")
  const [saving, setSaving] = useState(false)
  const load = useCallback(() => {
    api<{ notes: ShiftNote[] }>(`${base}/shift-notes`).then((d) => setNotes(d.notes)).catch(() => setNotes([]))
  }, [base])
  useEffect(() => { load() }, [load])
  async function save() {
    if (!text.trim() || saving) return
    setSaving(true)
    try {
      await api(`${base}/shift-notes`, { method: "POST", body: { text } })
      setText("")
      toast("Note saved for the next shift")
      load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save")
    } finally {
      setSaving(false)
    }
  }
  const latest = notes?.[0]
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="secondary" size="icon" className="relative size-8 shrink-0" aria-label="Shift notes" onClick={() => setOpenDlg(true)}>
            <StickyNote />
            {latest && Date.now() - new Date(latest.at).getTime() < 12 * 3600_000 && <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-brand" />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>Shift hand-over notes</TooltipContent>
      </Tooltip>
      <Dialog open={openDlg} onOpenChange={setOpenDlg}>
        <DialogContent className="sm:max-w-lg">
          <DialogTitle>Shift hand-over notes</DialogTitle>
          <Textarea placeholder="What should the next shift know? Fans to follow up, promises made, lists cleaned…" className="min-h-24"
            maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
          <Button onClick={save} disabled={!text.trim() || saving} className="self-end">{saving && <Loader2 className="animate-spin" />} Save note</Button>
          <Separator />
          <ScrollArea className="max-h-72">
            {notes === null && <Loader2 className="mx-auto my-4 size-4 animate-spin text-muted-foreground" />}
            {notes?.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">No notes yet.</p>}
            <div className="space-y-3">
              {notes?.map((n) => (
                <div key={n.id} className="rounded-lg border p-3">
                  <div className="mb-1 flex justify-between text-xs text-muted-foreground"><span>{n.author}</span><span>{new Date(n.at).toLocaleString()}</span></div>
                  <p className="whitespace-pre-wrap text-sm">{n.text}</p>
                </div>
              ))}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </>
  )
}

// Pick vault media (CRM uploads + the creator's Fanvue vault). It is attached to the composer, not sent here.
function VaultPickDialog({ base, conv, ladder, prior, onClose, onPick }: {
  base: string; conv: Conv; ladder: Ladder | null; prior: Record<string, string>; onClose: () => void; onPick: (items: VaultAsset[]) => void
}) {
  const [assets, setAssets] = useState<VaultAsset[] | null>(null)
  const [picks, setPicks] = useState<VaultAsset[]>([]) // 2+ items = a bundle in one PPV
  const [fvState, setFvState] = useState<"loading" | "done" | "failed">("loading")
  useEffect(() => {
    // Show CRM uploads right away; the creator's Fanvue vault is slower, so it is added when it arrives.
    let alive = true
    setFvState("loading")
    api<{ assets: VaultAsset[] }>(`${base}/vault`)
      .then((d) => d.assets.filter((a) => !a.creatorId || a.creatorId === conv.creatorId).sort((a, b) => a.priceCents - b.priceCents))
      .catch(() => [] as VaultAsset[])
      .then((a) => { if (alive) setAssets((prev) => [...a, ...(prev ?? []).filter((x) => x.fv)]) })
    api<{ items: { id: string; mediaType: string; name: string; priceCents: number; thumb: string; main: string }[] }>(`${base}/conversations/${conv.id}/fanvue-media`)
      .then((d) => {
        if (!alive) return
        const fan = d.items.map((m): VaultAsset => ({ id: m.id, creatorId: conv.creatorId, title: m.name, mediaType: m.mediaType, priceCents: m.priceCents, url: m.thumb || m.main, tags: [], fv: true }))
        setAssets((prev) => [...(prev ?? []).filter((x) => !x.fv), ...fan.filter((x) => !(prev ?? []).some((y) => y.id === x.id))])
        setFvState("done")
      })
      .catch(() => { if (alive) { setFvState("failed"); setAssets((prev) => prev ?? []) } })
    return () => { alive = false }
  }, [base, conv.creatorId, conv.id])
  function choose(a: VaultAsset) {
    setPicks((p) => p.some((x) => x.id === a.id) ? p.filter((x) => x.id !== a.id) : p.length < 10 ? [...p, a] : p)
  }
  // Ryan (pilot): show what was already sent or bought, but never block sending.
  const priorNote = picks.some((p) => prior[p.id] === "bought")
    ? "This fan already bought this. Resending it can cause a refund."
    : picks.some((p) => prior[p.id]) ? "You already sent this to this fan." : ""
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogTitle>Attach from Vault</DialogTitle>
        <p className="-mt-2 text-xs text-muted-foreground">Pick one item, or several to send a bundle. You set the price and send from the chat.</p>
        {ladder && (
          <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
            Price ladder: {ladder.boughtCount ? <>this fan bought {ladder.boughtCount} PPV, highest {money(ladder.lastBoughtCents)}.</> : <>no PPV bought yet, start with a cheaper one.</>}
            {ladder.nextCents > 0 && <> Next step: <b className="text-foreground">{money(ladder.nextCents)}</b>.</>}
          </p>
        )}
        <ScrollArea className="max-h-80">
          {assets === null && <Loader2 className="mx-auto my-6 size-5 animate-spin text-muted-foreground" />}
          {assets?.length === 0 && fvState === "done" && <p className="py-6 text-center text-sm text-muted-foreground">No vault items for {conv.creatorName}. Upload some on the Vault page.</p>}
          {fvState === "failed" && <p className="py-2 text-center text-xs text-destructive">Could not load the Fanvue vault. Close and try again.</p>}
          {fvState === "loading" && assets !== null && <p className="flex items-center justify-center gap-2 py-2 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Loading Fanvue vault…</p>}
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {assets?.map((a) => (
              <button key={a.id} onClick={() => choose(a)}
                className={cn("relative overflow-hidden rounded-lg border text-left", picks.some((p) => p.id === a.id) && "ring-2 ring-brand",
                  ladder?.nextCents === a.priceCents && a.priceCents > 0 && "border-brand")}>
                {a.mediaType === "video" && !a.fv
                  ? <video src={a.url} className="aspect-square w-full object-cover" muted />
                  : a.mediaType === "audio"
                  ? <div className="flex aspect-square w-full items-center justify-center bg-muted"><Mic className="size-6 text-muted-foreground" /></div>
                  : /* eslint-disable-next-line @next/next/no-img-element */ <img src={a.url} alt="" className="aspect-square w-full object-cover" />}
                <div className="truncate px-1.5 py-1 text-[11px]">{a.title}</div>
                {a.priceCents > 0 && <Badge className="absolute right-1 top-1 h-4 px-1 text-[10px]">{money(a.priceCents)}</Badge>}
                {prior[a.id] && (
                  <Badge className={cn("absolute bottom-6 left-1 h-4 px-1 text-[10px]", prior[a.id] === "bought" ? "bg-emerald-600 text-white" : "bg-amber-500 text-white")}>
                    {prior[a.id] === "bought" ? "Bought" : "Sent"}
                  </Badge>
                )}
              </button>
            ))}
          </div>
        </ScrollArea>
        {priorNote && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            <AlertTriangle className="size-4 shrink-0" /> <span className="flex-1">{priorNote} You can still send it.</span>
          </div>
        )}
        <Button className="w-full bg-brand text-brand-foreground hover:bg-brand/90" disabled={!picks.length} onClick={() => onPick(picks)}>
          Attach {picks.length > 1 ? `${picks.length} items` : picks.length === 1 ? "item" : ""}
        </Button>
      </DialogContent>
    </Dialog>
  )
}
