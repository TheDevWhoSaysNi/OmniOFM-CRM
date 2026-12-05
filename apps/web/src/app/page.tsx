import Image from "next/image"
import Link from "next/link"
import {
  ArrowDown, ArrowUpRight, BarChart3, CalendarClock, Film, Check, Image as ImageIcon, Inbox, Link2, Megaphone, MessagesSquare, Minus, Plug, ShieldCheck, Split, UserSearch, Users,
} from "lucide-react"
import { LiveFeed } from "@/components/live-feed"
import { Logo } from "@/components/logo"

/* ---------- product visuals (example data) ---------- */

function FanCard() {
  return (
    <div className="border border-[var(--l-ink)] bg-[var(--l-surface)]">
      <div className="flex items-baseline justify-between border-b border-[var(--l-line)] px-5 py-4">
        <div>
          <div className="font-display text-lg font-bold">mike_88</div>
          <div className="text-xs text-[var(--l-muted)]">Fanvue · subscribed 7 mo · renews Dec 3</div>
        </div>
        <span className="bg-[var(--l-ink)] px-2 py-0.5 font-data text-[11px] uppercase tracking-wider text-[var(--l-on-ink)]">Whale</span>
      </div>
      <dl className="grid grid-cols-3 border-b border-[var(--l-line)]">
        {[["Lifetime", "$1,840"], ["PPV unlocks", "14"], ["Tips", "$420"]].map(([l, v], i) => (
          <div key={l} className={`px-5 py-4 ${i < 2 ? "border-r border-[var(--l-line)]" : ""}`}>
            <dt className="text-[11px] uppercase tracking-wider text-[var(--l-muted)]">{l}</dt>
            <dd className="font-data text-xl">{v}</dd>
          </div>
        ))}
      </dl>
      <ul className="px-5 py-3 text-sm">
        {[["Sunset Set · 12 pics", "$25", "bought"], ["Shower video · 2:14", "$40", "bought"], ["Gym session · 1:30", "$35", "ignored"]].map(([t, p, s]) => (
          <li key={t} className="flex items-center justify-between py-1.5">
            <span className={s === "ignored" ? "text-[var(--l-muted)] line-through" : ""}>{t}</span>
            <span className={`font-data text-xs ${s === "bought" ? "text-[var(--l-money)]" : "text-[var(--l-muted)]"}`}>{s === "bought" ? `paid ${p}` : "ignored"}</span>
          </li>
        ))}
      </ul>
      <p className="border-t border-[var(--l-line)] px-5 py-3 text-sm">
        <span className="text-[var(--l-muted)]">Note · Mia:</span> Likes beach sets. Online 9pm–1am EST.
      </p>
    </div>
  )
}

function VaultGrid() {
  const items: [string, string, string, boolean, string][] = [
    ["Sunset Set", "12 photos", "$25", false, "owned"],
    ["Shower video", "2:14 video", "$40", true, ""],
    ["Gym session", "1:30 video", "$35", true, "pick"],
    ["Mirror selfies", "8 photos", "$15", false, ""],
  ]
  return (
    <div className="border border-[var(--l-ink)] bg-[var(--l-surface)]">
      <div className="flex items-center justify-between border-b border-[var(--l-line)] px-5 py-4">
        <div>
          <div className="font-display text-lg font-bold">Attach from Vault</div>
          <div className="text-xs text-[var(--l-muted)]">Sending to mike_88 · price ladder says $35 next</div>
        </div>
        <span className="border border-[var(--l-ink)] px-2 py-0.5 font-data text-[11px] uppercase tracking-wider">No download</span>
      </div>
      <ul className="text-sm">
        {items.map(([t, d, p, video, s]) => (
          <li key={t} className={`flex items-center gap-3 border-b border-[var(--l-line)] px-5 py-3 last:border-0 ${s === "pick" ? "bg-[var(--l-bg)]" : ""}`}>
            <span className="flex size-10 shrink-0 items-center justify-center bg-[var(--l-bg)] text-[var(--l-muted)]">
              {video ? <Film className="size-4" /> : <ImageIcon className="size-4" />}
            </span>
            <div className="min-w-0 flex-1">
              <div className={s === "owned" ? "text-[var(--l-muted)] line-through" : "font-medium"}>{t}</div>
              <div className="text-xs text-[var(--l-muted)]">{s === "owned" ? "mike_88 already bought this" : d}</div>
            </div>
            <span className="font-data text-xs">{p}</span>
            {s === "pick" && <span className="bg-[var(--l-ink)] px-2 py-1 text-xs text-[var(--l-on-ink)]">Attach</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

function ShiftTable() {
  const rows = [["Mia Torres", "18:00–02:00", "48s", "35%", "$9,420"], ["Jay Brooks", "20:00–04:00", "1m 12s", "27%", "$6,870"], ["Kai Nguyen", "12:00–18:00", "1m 40s", "23%", "$3,150"]]
  return (
    <div className="overflow-x-auto border border-[var(--l-ink)] bg-[var(--l-surface)]">
      <table className="w-full min-w-[460px] text-sm">
        <thead>
          <tr className="border-b border-[var(--l-ink)] text-left text-[11px] uppercase tracking-wider text-[var(--l-muted)]">
            <th className="px-4 py-2.5 font-medium">Chatter</th><th className="px-4 py-2.5 font-medium">Shift</th>
            <th className="px-4 py-2.5 font-medium">Reply</th><th className="px-4 py-2.5 font-medium">PPV conv.</th><th className="px-4 py-2.5 text-right font-medium">Revenue</th>
          </tr>
        </thead>
        <tbody className="font-data">
          {rows.map((r) => (
            <tr key={r[0]} className="border-b border-[var(--l-line)] last:border-0">
              <td className="px-4 py-3 font-sans font-medium">{r[0]}</td>
              <td className="px-4 py-3 text-[var(--l-muted)]">{r[1]}</td><td className="px-4 py-3">{r[2]}</td><td className="px-4 py-3">{r[3]}</td>
              <td className="px-4 py-3 text-right text-[var(--l-money)]">{r[4]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function BotCard() {
  return (
    <div className="border border-[var(--l-ink)] bg-[var(--l-surface)]">
      <div className="flex items-center justify-between border-b border-[var(--l-line)] px-5 py-4">
        <div>
          <div className="font-display text-lg font-bold">jordan.k</div>
          <div className="text-xs text-[var(--l-muted)]">Chatting as Luna · bot was replying</div>
        </div>
        <span className="bg-[var(--l-accent)] px-2 py-0.5 font-data text-[11px] uppercase tracking-wider text-[var(--l-on-ink)]">Needs human</span>
      </div>
      <p className="border-b border-[var(--l-line)] px-5 py-3 text-sm"><span className="text-[var(--l-muted)]">Fan:</span> can you make me a custom video?</p>
      <div className="grid grid-cols-3 gap-px bg-[var(--l-line)] text-center text-xs">
        {[["Take over", true], ["Pause 1 hour", false], ["Pause until resumed", false]].map(([t, on]) => (
          <div key={String(t)} className={`px-2 py-3 ${on ? "bg-[var(--l-ink)] text-[var(--l-on-ink)]" : "bg-[var(--l-surface)]"}`}>{t}</div>
        ))}
      </div>
      <p className="px-5 py-3 text-xs text-[var(--l-muted)]">Queued bot replies are cancelled. The bot stays off while a chatter is in the chat.</p>
    </div>
  )
}

function CampaignCard() {
  const rows = [["Whales", "skipped", "never mass messaged"], ["No-mass list", "skipped", "fans who opted out"], ["Active subscribers", "1,240", "curiosity opener, no cold PPV"], ["Unopened after 12h", "unsent", "automatic"]]
  return (
    <div className="border border-[var(--l-ink)] bg-[var(--l-surface)]">
      <div className="border-b border-[var(--l-line)] px-5 py-4">
        <div className="font-display text-lg font-bold">Weekend opener</div>
        <div className="text-xs text-[var(--l-muted)]">Scheduled · Sat 20:00 · text only</div>
      </div>
      <ul className="text-sm">
        {rows.map(([a, b, c]) => (
          <li key={a} className="flex items-center justify-between border-b border-[var(--l-line)] px-5 py-2.5 last:border-0">
            <span>{a}<span className="ml-2 text-xs text-[var(--l-muted)]">{c}</span></span>
            <span className="font-data text-xs">{b}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/* ---------- content ---------- */

const features = [
  { label: "Fan spend", title: "Know who you're talking to before you type.", body: "Lifetime spend, every PPV they bought or ignored, renewal date and your team's notes sit next to the chat. Chatters stop pitching $10 sets to a fan who drops $100 tips.", visual: <FanCard /> },
  { label: "Vault", title: "Chatters can sell your content. They can't take it.", body: "Media attaches straight from the vault with no download button. If a fan already owns a set, it's marked before anyone sends it again.", visual: <VaultGrid /> },
  { label: "Bot control", title: "The bot sells. Your team steps in when it counts.", body: "When the OmniOFM Chatbot hands a fan to a human, the chat jumps to the top of the inbox. Take over in one click, or pause the bot for one fan for a set time or until you turn it back on.", visual: <BotCard /> },
  { label: "Mass messages", title: "Mass messages that don't burn your best fans.", body: "Short openers go out on a schedule. Whales and the no-mass list are always skipped, and messages nobody opened are unsent automatically.", visual: <CampaignCard /> },
  { label: "Shifts & revenue", title: "See which chatter earns, on which shift.", body: "Reply time, PPV conversion and revenue per chatter, matched to the hours they clocked. Synced with your QC tool, so payroll and performance use the same numbers.", visual: <ShiftTable /> },
]

const pages = [
  { icon: Inbox, title: "Inbox", body: "Every creator's chats in one place, with shift view, follow-ups, priority sort, chat tabs, scripts and GIFs." },
  { icon: UserSearch, title: "Fan profile", body: "Spend, subscription, purchase history, media already sent, LAWN profile, tags and Fanvue notes." },
  { icon: ImageIcon, title: "Vault", body: "Photos, videos, audio and PDFs with prices and tags. Large videos are compressed before upload." },
  { icon: Megaphone, title: "Campaigns", body: "Scheduled mass messages with smart audiences, saved scripts and automatic unsend." },
  { icon: CalendarClock, title: "Shift schedule", body: "A weekly roster of who covers which creator and when, plus clock in and clock out." },
  { icon: BarChart3, title: "Analytics", body: "Earnings by source, message activity, chatter performance and a sales leaderboard." },
  { icon: MessagesSquare, title: "Reports", body: "The latest messages your team sent, and every fan ranked by spend across all your creators." },
  { icon: Link2, title: "Tracking links", body: "Clicks and revenue for each Fanvue tracking link, so you know which traffic source pays." },
  { icon: Split, title: "Tip credit", body: "Reassign or split a tip between chatters when the credit went to the wrong person." },
  { icon: Plug, title: "Connections", body: "One agency login for all your creators. New creators are added automatically." },
  { icon: Users, title: "Team", body: "Invite people by email, set their role and choose which creators each chatter sees." },
  { icon: ShieldCheck, title: "Security", body: "Two-factor sign-in with any authenticator app, encrypted keys and no downloads for chatters." },
]

const pillars = [
  { tag: "Chat", title: "One inbox", body: "Every creator's fans in one place, with spend, history and notes beside each chat.", href: "#product", dark: true },
  { tag: "Sell", title: "Vault and PPV", body: "Attach media, follow the price ladder and never resend what a fan already owns.", href: "#product" },
  { tag: "Run", title: "Team and reports", body: "Roles, shift schedule, leaderboard and reports, so you know who sells and when.", href: "#dashboard" },
]

const roles = ["Owner", "Admin", "Manager", "Chatter"]
const perms: [string, boolean[]][] = [
  ["Reply to fans and send PPVs", [true, true, true, true]],
  ["See only assigned creators", [false, false, false, true]],
  ["Run mass DMs and edit scripts", [true, true, true, false]],
  ["Download raw vault files", [true, true, false, false]],
  ["Connect platforms and bots", [true, true, false, false]],
  ["See billing and full earnings", [true, true, false, false]],
]

const faqs = [
  ["Which platforms work today?", "Fanvue today. Stacked and Telegram are next. OnlyFans will come through an approved vendor once one is confirmed."],
  ["Do I need OmniOFM Chatbot?", "No. The CRM works on its own. If you run the Chatbot, you can pause it per chat and its handoffs land in your inbox."],
  ["Can a chatter save my content?", "Not from the CRM. Chatters preview and attach media; raw files are only downloadable by Owners and Admins."],
  ["Do I need to connect every creator one by one?", "No. Log in once with your Fanvue agency account and all your creators come in. New creators you add later show up automatically."],
  ["Can a creator use it on their own?", "Yes. A solo creator can connect their own Fanvue account and run their own workspace."],
  ["How does the bot hand a chat to a human?", "When the OmniOFM Chatbot hands off a fan, the chat is marked Needs human in the inbox. A chatter takes over in one click, and the bot stops replying to that fan."],
  ["Can I pause the bot for one fan?", "Yes. Pause it until you turn it back on, or for a set time. Queued bot replies are cancelled, and the bot stays off while a chatter is still in the chat."],
  ["Will chatters resend something a fan already bought?", "The CRM checks the fan's purchases and warns before anything they already own is sent again."],
  ["Are whales left out of mass messages?", "Yes. Whales and fans on the no-mass list are always skipped, and unopened mass messages are unsent automatically."],
  ["Can I upload big videos?", "Yes, up to 1.5 GB per file. Large videos are compressed before they go to Fanvue."],
  ["How do I keep my account safe?", "Turn on two-factor sign-in in Settings and scan the QR code with any authenticator app. Platform keys are stored encrypted."],
  ["How is billing handled?", "Pricing is not public yet. Chatbot credits are billed separately by OmniOFM and shown read-only here."],
]

export default function Landing() {
  return (
    <div className="landing min-h-screen">
      {/* Nav */}
      <header className="border-b border-[var(--l-line)]">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-4 sm:px-6">
          <Logo />
          <nav className="hidden gap-6 text-sm text-[var(--l-muted)] md:flex">
            <a href="#product" className="hover:text-[var(--l-ink)]">Product</a>
            <a href="#dashboard" className="hover:text-[var(--l-ink)]">Dashboard</a>
            <a href="#roles" className="hover:text-[var(--l-ink)]">Roles</a>
            <a href="#faq" className="hover:text-[var(--l-ink)]">FAQ</a>
          </nav>
          <div className="ml-auto flex items-center gap-5 text-sm">
            <Link href="/login" className="hover:underline">Log in</Link>
            <Link href="/signup" className="bg-[var(--l-ink)] px-4 py-2 font-medium text-[var(--l-on-ink)] hover:brightness-90">Sign up</Link>
          </div>
        </div>
      </header>

      {/* Hero: thesis left, live feed right */}
      <section className="mx-auto grid max-w-6xl gap-12 px-4 pt-16 pb-14 sm:px-6 lg:grid-cols-[1.25fr_1fr] lg:pt-24">
        <div className="flex flex-col justify-center">
          <p className="font-data text-xs uppercase tracking-[0.18em] text-[var(--l-muted)]">CRM for creator agencies</p>
          <h1 className="font-display mt-5 text-5xl leading-[0.95] font-extrabold tracking-[-0.03em] sm:text-7xl">
            Every fan.<br />Every creator.<br /><span className="text-[var(--l-accent)]">One inbox.</span>
          </h1>
          <p className="mt-7 max-w-lg text-lg leading-relaxed text-[var(--l-muted)]">
            Your chatters work every Fanvue creator from one screen, with each fan&apos;s spend beside the chat, a vault they can&apos;t download from, and revenue tracked per shift.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-6">
            <Link href="/signup" className="bg-[var(--l-ink)] px-6 py-3.5 font-medium text-[var(--l-on-ink)] hover:brightness-90">Sign up</Link>
            <Link href="/login" className="border border-[var(--l-ink)] px-6 py-3.5 font-medium hover:bg-[var(--l-surface)]">Log in</Link>
            <a href="#dashboard" className="group flex items-center gap-1 font-medium">
              See what&apos;s inside <ArrowDown className="size-4 transition group-hover:translate-y-0.5" />
            </a>
          </div>
          <p className="mt-5 text-sm text-[var(--l-muted)]">Built with agency chatters, for the way they actually sell.</p>
        </div>
        <div className="flex flex-col justify-end">
          <LiveFeed />
        </div>
      </section>

      {/* Product screenshot */}
      <section className="overflow-hidden border-y border-[var(--l-band)] bg-[var(--l-band)]">
        <div className="mx-auto max-w-6xl px-4 pt-10 sm:px-6">
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2 text-[var(--l-band-fg)]">
            <span className="font-display text-xl font-bold">The inbox your chatters live in</span>
            <span className="font-data text-xs text-[var(--l-band-fg-soft)]">/crm/suncoast/inbox</span>
          </div>
          <div>
            <Image src="/screens/inbox.jpg" alt="OmniOFM CRM inbox with fan list, chat thread and bot toggle" width={1536} height={659} priority className="block h-auto w-full border border-b-0 border-[var(--l-band-line)]" />
          </div>
        </div>
      </section>

      {/* Statement */}
      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="grid gap-8 lg:grid-cols-[1fr_1.2fr] lg:items-end">
          <h2 className="font-display text-4xl font-bold tracking-tight sm:text-5xl">Every agency is a chatting business.</h2>
          <p className="text-lg leading-relaxed text-[var(--l-muted)]">
            Fans pay for attention, and reply speed drives sales. Growing means more creators, more chatters and more chats every hour. OmniOFM CRM puts your creators, your team and your content in one place, so nothing slips between shifts.
          </p>
        </div>
      </section>

      {/* Pillars */}
      <section className="border-t border-[var(--l-line)]">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <h2 className="font-display text-4xl leading-[1.05] font-bold tracking-tight sm:text-6xl">Run your chatters.<br />Keep your content.</h2>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-[var(--l-muted)]">Connect your Fanvue agency once, invite your team and give each chatter the creators they work. The CRM handles the rest.</p>
          <div className="mt-12 grid gap-4 md:grid-cols-3">
            {pillars.map((p) => (
              <a key={p.tag} href={p.href} className={`group flex flex-col border p-6 transition hover:border-[var(--l-ink)] ${p.dark ? "border-[var(--l-ink)]" : "border-[var(--l-line)]"} bg-[var(--l-surface)]`}>
                <div className="flex items-start justify-between">
                  <span className="rounded-full bg-[var(--l-bg)] px-2.5 py-0.5 text-xs">{p.tag}</span>
                  <span className={`flex size-9 items-center justify-center rounded-full border ${p.dark ? "border-[var(--l-ink)] bg-[var(--l-ink)] text-[var(--l-on-ink)]" : "border-[var(--l-line)] group-hover:border-[var(--l-ink)]"}`}>
                    <ArrowUpRight className="size-4" />
                  </span>
                </div>
                <div className="font-display mt-6 text-2xl font-bold">{p.title}</div>
                <p className="mt-2 text-sm leading-relaxed text-[var(--l-muted)]">{p.body}</p>
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* Facts strip */}
      <section className="border-b border-[var(--l-line)]">
        <dl className="mx-auto grid max-w-6xl grid-cols-2 px-4 sm:px-6 md:grid-cols-4">
          {[["Platforms", "Fanvue", "Stacked and Telegram next"], ["Roles", "4", "scoped per creator"], ["Secrets", "AES-256-GCM", "encrypted at rest"], ["Chatter downloads", "0", "preview and attach only"]].map(([k, v, s], i) => (
            <div key={k} className={`py-7 pr-4 ${i % 2 ? "pl-4 md:pl-6" : ""} ${i > 0 ? "md:border-l md:border-[var(--l-line)] md:pl-6" : ""}`}>
              <dt className="text-[11px] uppercase tracking-wider text-[var(--l-muted)]">{k}</dt>
              <dd className="font-data mt-1 text-lg">{v}</dd>
              <dd className="text-xs text-[var(--l-muted)]">{s}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Features */}
      <section id="product" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <h2 className="font-display max-w-2xl text-4xl font-bold tracking-tight sm:text-5xl">Built around how chatting teams actually sell.</h2>
        <div className="mt-16 grid gap-20">
          {features.map((f, i) => (
            <div key={f.label} className="grid items-center gap-10 lg:grid-cols-2">
              <div className={i % 2 ? "lg:order-2" : ""}>
                <p className="font-data text-xs uppercase tracking-[0.18em] text-[var(--l-accent)]">{f.label}</p>
                <h3 className="font-display mt-3 text-3xl font-bold tracking-tight">{f.title}</h3>
                <p className="mt-4 max-w-md leading-relaxed text-[var(--l-muted)]">{f.body}</p>
              </div>
              <div className="min-w-0">{f.visual}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Everything in the dashboard */}
      <section id="dashboard" className="border-t border-[var(--l-line)]">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <h2 className="font-display max-w-2xl text-4xl font-bold tracking-tight">Everything your agency runs on, in one dashboard.</h2>
          <p className="mt-4 max-w-xl leading-relaxed text-[var(--l-muted)]">Each page below is part of the CRM today.</p>
          <div className="mt-12 grid gap-px border border-[var(--l-ink)] bg-[var(--l-ink)] sm:grid-cols-2 lg:grid-cols-3">
            {pages.map(({ icon: Icon, title, body }) => (
              <div key={title} className="bg-[var(--l-surface)] p-6">
                <Icon className="size-5" />
                <div className="font-display mt-3 text-lg font-bold">{title}</div>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--l-muted)]">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Roles matrix */}
      <section id="roles" className="border-y border-[var(--l-line)] bg-[var(--l-surface)]">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.6fr]">
          <div>
            <h2 className="font-display text-4xl font-bold tracking-tight">Hire chatters without handing over the keys.</h2>
            <p className="mt-4 leading-relaxed text-[var(--l-muted)]">Each person gets a role per workspace. Chatters only see the creators you assign them, and never billing, credentials or raw files.</p>
          </div>
          <div className="min-w-0 overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="border-b border-[var(--l-ink)]">
                  <th className="py-3 text-left font-medium text-[var(--l-muted)]">Permission</th>
                  {roles.map((r) => <th key={r} className="font-display w-20 py-3 text-center font-bold">{r}</th>)}
                </tr>
              </thead>
              <tbody>
                {perms.map(([p, v]) => (
                  <tr key={p} className="border-b border-[var(--l-line)]">
                    <td className="py-3 pr-4">{p}</td>
                    {v.map((ok, i) => (
                      <td key={i} className="py-3 text-center">
                        {ok ? <Check className="mx-auto size-4" /> : <Minus className="mx-auto size-4 text-[var(--l-line)]" />}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Setup */}
      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <h2 className="font-display text-3xl font-bold tracking-tight">From sign-up to first reply</h2>
        <ol className="mt-10 grid gap-px border border-[var(--l-ink)] bg-[var(--l-ink)] md:grid-cols-3">
          {[["Connect", "Log in with your Fanvue agency account. Creators and chats import automatically."], ["Invite", "Add chatters by email and tick which creators each one can see."], ["Sell", "Chatters reply, attach vault sets and price PPVs. You watch revenue by shift."]].map(([t, d], i) => (
            <li key={t} className="bg-[var(--l-bg)] p-6">
              <span className="font-data text-xs text-[var(--l-muted)]">Step {i + 1}</span>
              <div className="font-display mt-2 text-xl font-bold">{t}</div>
              <p className="mt-2 text-sm leading-relaxed text-[var(--l-muted)]">{d}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* FAQ */}
      <section id="faq" className="border-t border-[var(--l-line)]">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_2fr]">
          <h2 className="font-display text-4xl font-bold tracking-tight">Questions</h2>
          <div className="border-t border-[var(--l-ink)]">
            {faqs.map(([q, a]) => (
              <details key={q} className="group border-b border-[var(--l-line)] py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                  {q}<span className="font-data text-[var(--l-muted)] group-open:hidden">+</span><span className="font-data hidden text-[var(--l-muted)] group-open:inline">−</span>
                </summary>
                <p className="mt-3 max-w-xl leading-relaxed text-[var(--l-muted)]">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="bg-[var(--l-band)] text-[var(--l-band-fg)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-20 sm:px-6 md:flex-row md:items-end md:justify-between">
          <h2 className="font-display max-w-xl text-4xl leading-tight font-bold tracking-tight sm:text-5xl">Move your chatters in this afternoon.</h2>
          <div className="flex flex-wrap items-center gap-6">
            <Link href="/signup" className="bg-[var(--l-accent)] px-6 py-3.5 font-medium text-[var(--l-on-ink)] hover:brightness-95">Sign up</Link>
            <Link href="/login" className="font-medium text-[var(--l-band-fg-soft)] underline-offset-4 hover:underline">Log in</Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-10 text-sm text-[var(--l-muted)] sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <Logo />
        <div className="flex gap-6"><a href="#" className="hover:text-[var(--l-ink)]">Privacy</a><a href="#" className="hover:text-[var(--l-ink)]">Terms</a><a href="#" className="hover:text-[var(--l-ink)]">Status</a></div>
        <span>© 2026 Suncoast Servers</span>
      </footer>
    </div>
  )
}
