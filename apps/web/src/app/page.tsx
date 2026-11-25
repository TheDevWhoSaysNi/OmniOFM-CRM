import Image from "next/image"
import Link from "next/link"
import { ArrowUpRight, Check, Minus } from "lucide-react"
import { LiveFeed } from "@/components/live-feed"

/* ---------- product visuals (example data) ---------- */

function FanCard() {
  return (
    <div className="border border-[var(--l-ink)] bg-[var(--l-surface)]">
      <div className="flex items-baseline justify-between border-b border-[var(--l-line)] px-5 py-4">
        <div>
          <div className="font-display text-lg font-bold">mike_88</div>
          <div className="text-xs text-[var(--l-muted)]">Fanvue · subscribed 7 mo · renews Dec 3</div>
        </div>
        <span className="bg-[var(--l-ink)] px-2 py-0.5 font-data text-[11px] uppercase tracking-wider text-white">Whale</span>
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
  const items = [
    ["Sunset Set", "$25", "owned"], ["Mirror selfies", "$15", ""], ["Gym session", "$35", ""],
    ["Lingerie try-on", "$50", "locked"], ["Morning coffee", "$10", ""], ["Pool day", "$30", ""],
  ]
  const tones = ["#d9c7bd", "#c3ccd6", "#c9d3c4", "#d6c4cc", "#e0d6c2", "#c2d2d4"]
  return (
    <div className="grid grid-cols-3 gap-px border border-[var(--l-ink)] bg-[var(--l-ink)]">
      {items.map(([t, p, s], i) => (
        <div key={t} className="bg-[var(--l-surface)]">
          <div className="relative aspect-square" style={{ background: tones[i] }}>
            {s === "owned" && <span className="absolute top-2 left-2 bg-[var(--l-ink)] px-1.5 py-0.5 font-data text-[10px] uppercase text-white">fan owns this</span>}
            {s === "locked" && <span className="absolute top-2 left-2 bg-white px-1.5 py-0.5 font-data text-[10px] uppercase">no download</span>}
          </div>
          <div className="flex justify-between px-2.5 py-2 text-xs"><span className="truncate">{t}</span><span className="font-data">{p}</span></div>
        </div>
      ))}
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

/* ---------- content ---------- */

const features = [
  { label: "Fan spend", title: "Know who you're talking to before you type.", body: "Lifetime spend, every PPV they bought or ignored, renewal date and your team's notes sit next to the chat. Chatters stop pitching $10 sets to a fan who drops $100 tips.", visual: <FanCard /> },
  { label: "Vault", title: "Chatters can sell your content. They can't take it.", body: "Media attaches straight from the vault with no download button. If a fan already owns a set, it's marked before anyone sends it again.", visual: <VaultGrid /> },
  { label: "Shifts & revenue", title: "See which chatter earns, on which shift.", body: "Reply time, PPV conversion and revenue per chatter, matched to the hours they clocked. Synced with your QC tool, so payroll and performance use the same numbers.", visual: <ShiftTable /> },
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

const plans = [
  { name: "Starter", price: 49, who: "1 creator, 2 seats", items: ["Unified inbox", "Vault and scripts", "Fan spend panel"] },
  { name: "Pro", price: 149, who: "10 creators, 15 seats", items: ["Everything in Starter", "Mass DMs and segments", "Chatter analytics", "Chatbot bridge"], pick: true },
  { name: "Agency", price: 399, who: "Unlimited creators and seats", items: ["Everything in Pro", "Shift and QC sync", "Priority support"] },
]

const faqs = [
  ["Which platforms work today?", "Fanvue and Stacked. Telegram is next. OnlyFans will come through an approved vendor once one is confirmed."],
  ["Do I need OmniOFM Chatbot?", "No. The CRM works on its own. If you run the Chatbot, you can pause it per chat and its handoffs land in your inbox."],
  ["Can a chatter save my content?", "Not from the CRM. Chatters preview and attach media; raw files are only downloadable by Owners and Admins."],
  ["How is billing handled?", "One monthly plan per workspace. Chatbot credits are billed separately by OmniOFM and shown read-only here."],
]

export default function Landing() {
  return (
    <div className="landing min-h-screen">
      {/* Nav */}
      <header className="border-b border-[var(--l-line)]">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-4 sm:px-6">
          <Link href="/" className="font-display text-lg font-extrabold tracking-tight">omniofm<span className="text-[var(--l-accent)]">.</span>crm</Link>
          <nav className="hidden gap-6 text-sm text-[var(--l-muted)] md:flex">
            <a href="#product" className="hover:text-[var(--l-ink)]">Product</a>
            <a href="#roles" className="hover:text-[var(--l-ink)]">Roles</a>
            <a href="#pricing" className="hover:text-[var(--l-ink)]">Pricing</a>
            <a href="#faq" className="hover:text-[var(--l-ink)]">FAQ</a>
          </nav>
          <div className="ml-auto flex items-center gap-5 text-sm">
            <Link href="/login" className="hover:underline">Log in</Link>
            <Link href="/signup" className="bg-[var(--l-ink)] px-4 py-2 font-medium text-white hover:bg-black">Start free trial</Link>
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
            Your chatters work Fanvue and Stacked from one screen, with each fan&apos;s spend beside the chat, a vault they can&apos;t download from, and revenue tracked per shift.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-6">
            <Link href="/signup" className="bg-[var(--l-accent)] px-6 py-3.5 font-medium text-white hover:brightness-95">Start 14-day trial</Link>
            <Link href="/crm/demo" className="group flex items-center gap-1 font-medium">
              Open the demo workspace <ArrowUpRight className="size-4 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </Link>
          </div>
          <p className="mt-5 text-sm text-[var(--l-muted)]">No card needed. Connect your first creator in about two minutes.</p>
        </div>
        <div className="flex flex-col justify-end">
          <LiveFeed />
        </div>
      </section>

      {/* Product screenshot, bleeding right */}
      <section className="overflow-hidden border-y border-[var(--l-ink)] bg-[var(--l-ink)]">
        <div className="mx-auto max-w-6xl px-4 pt-10 sm:px-6">
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2 text-white">
            <span className="font-display text-xl font-bold">The inbox your chatters live in</span>
            <span className="font-data text-xs text-white/60">/crm/suncoast/inbox</span>
          </div>
          <div className="-mr-4 sm:-mr-40">
            <Image src="/screens/inbox.jpg" alt="OmniOFM CRM inbox with fan list, chat thread and bot toggle" width={1536} height={659} priority className="block w-full border border-b-0 border-white/20" />
          </div>
        </div>
      </section>

      {/* Facts strip */}
      <section className="border-b border-[var(--l-line)]">
        <dl className="mx-auto grid max-w-6xl grid-cols-2 px-4 sm:px-6 md:grid-cols-4">
          {[["Platforms", "Fanvue · Stacked", "Telegram next"], ["Roles", "4", "scoped per creator"], ["Secrets", "AES-256-GCM", "encrypted at rest"], ["Chatter downloads", "0", "preview and attach only"]].map(([k, v, s], i) => (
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
          {[["Connect", "Log in with Fanvue or Stacked. Creators and chats import automatically."], ["Invite", "Add chatters by email and tick which creators each one can see."], ["Sell", "Chatters reply, attach vault sets and price PPVs. You watch revenue by shift."]].map(([t, d], i) => (
            <li key={t} className="bg-[var(--l-bg)] p-6">
              <span className="font-data text-xs text-[var(--l-muted)]">Step {i + 1}</span>
              <div className="font-display mt-2 text-xl font-bold">{t}</div>
              <p className="mt-2 text-sm leading-relaxed text-[var(--l-muted)]">{d}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Pricing */}
      <section id="pricing" className="border-t border-[var(--l-line)]">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 className="font-display text-4xl font-bold tracking-tight">Pricing</h2>
            <p className="text-sm text-[var(--l-muted)]">Monthly, per workspace. 14-day free trial. Chatbot credits billed separately.</p>
          </div>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {plans.map((p) => (
              <div key={p.name} className={`flex flex-col border bg-[var(--l-surface)] p-7 ${p.pick ? "border-2 border-[var(--l-accent)]" : "border-[var(--l-line)]"}`}>
                <div className="flex items-baseline justify-between">
                  <h3 className="font-display text-xl font-bold">{p.name}</h3>
                  {p.pick && <span className="font-data text-[11px] uppercase tracking-wider text-[var(--l-accent)]">Most agencies</span>}
                </div>
                <p className="mt-1 text-sm text-[var(--l-muted)]">{p.who}</p>
                <p className="mt-6"><span className="font-data text-4xl">${p.price}</span><span className="text-sm text-[var(--l-muted)]"> /month</span></p>
                <ul className="mt-6 flex-1 space-y-2.5 text-sm">
                  {p.items.map((it) => <li key={it} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0" />{it}</li>)}
                </ul>
                <Link href="/signup" className={`mt-8 py-3 text-center font-medium ${p.pick ? "bg-[var(--l-accent)] text-white hover:brightness-95" : "border border-[var(--l-ink)] hover:bg-[var(--l-bg)]"}`}>
                  Start trial
                </Link>
              </div>
            ))}
          </div>
        </div>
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
      <section className="bg-[var(--l-ink)] text-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-20 sm:px-6 md:flex-row md:items-end md:justify-between">
          <h2 className="font-display max-w-xl text-4xl leading-tight font-bold tracking-tight sm:text-5xl">Move your chatters in this afternoon.</h2>
          <div className="flex flex-wrap items-center gap-6">
            <Link href="/signup" className="bg-[var(--l-accent)] px-6 py-3.5 font-medium text-white hover:brightness-95">Start 14-day trial</Link>
            <Link href="/crm/demo" className="font-medium text-white/80 underline-offset-4 hover:underline">See the demo</Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-10 text-sm text-[var(--l-muted)] sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <span className="font-display font-extrabold text-[var(--l-ink)]">omniofm<span className="text-[var(--l-accent)]">.</span>crm</span>
        <div className="flex gap-6"><a href="#" className="hover:text-[var(--l-ink)]">Privacy</a><a href="#" className="hover:text-[var(--l-ink)]">Terms</a><a href="#" className="hover:text-[var(--l-ink)]">Status</a></div>
        <span>© 2026 Suncoast Servers</span>
      </footer>
    </div>
  )
}
