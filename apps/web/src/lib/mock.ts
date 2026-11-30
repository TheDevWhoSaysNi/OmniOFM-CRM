// Mock data for the UI. Replace with API calls once the backend exists.

export type Platform = "fanvue" | "stacked" | "onlyfans" | "telegram"

export const workspace = {
  slug: "demo",
  name: "Suncoast Agency",
  plan: "Pro",
  mode: "agency" as "agency" | "creator",
  autoSyncCreators: true,
  chatbotCredits: 12480,
  botSpendKillDollars: 500,
}

export const me = { name: "Ryan Ellenburg", email: "ryan@agency.com", role: "owner" as const }

export const creators = [
  { id: "c1", name: "Ava Monroe", agency: "Glow Agency", avatar: "https://i.pravatar.cc/150?img=47", handle: "@avamonroe", platform: "fanvue" as Platform, syncSource: "Fanvue Agency", subs: 4820, revenue30d: 38450, bot: true, botState: "On" as const, status: "online", chatters: ["Mia", "Jay"] },
  { id: "c2", name: "Luna Hart", agency: "Glow Agency", avatar: "https://i.pravatar.cc/150?img=45", handle: "@lunahart", platform: "fanvue" as Platform, syncSource: "OmniOFM Chatbot", subs: 3105, revenue30d: 27190, bot: true, botState: "Paused (handoff)" as const, status: "online", chatters: ["Jay"] },
  { id: "c3", name: "Sofia Reyes", agency: "Luxe Agency", avatar: "https://i.pravatar.cc/150?img=44", handle: "@sofiareyes", platform: "stacked" as Platform, syncSource: "Stacked OAuth", subs: 1940, revenue30d: 15820, bot: false, botState: "Off" as const, status: "away", chatters: ["Kai"] },
  { id: "c4", name: "Ivy Chen", agency: "Luxe Agency", avatar: "https://i.pravatar.cc/150?img=32", handle: "@ivychen", platform: "onlyfans" as Platform, syncSource: "Vendor API", subs: 2670, revenue30d: 21340, bot: false, botState: "Off" as const, status: "offline", chatters: ["Mia", "Kai"] },
]

export const conversations = [
  { id: "t1", fan: "mike_88", creatorId: "c1", platform: "fanvue" as Platform, last: "you there babe? 👀", time: "2m", unread: 2, spend: 1840, tags: ["Whale", "VIP"], handoff: false, online: true, botActive: false, botKillReason: "Spend ≥ $500", botProvider: "OmniOFM Bot" },
  { id: "t2", fan: "jordan.k", creatorId: "c2", platform: "fanvue" as Platform, last: "how much for the beach set?", time: "6m", unread: 1, spend: 320, tags: ["Buyer"], handoff: true, online: true, botActive: false, botKillReason: "Needs human", botProvider: "OmniOFM Bot" },
  { id: "t3", fan: "theo_w", creatorId: "c1", platform: "fanvue" as Platform, last: "Bot: Sent you something special 💕", time: "14m", unread: 0, spend: 95, tags: [], handoff: false, online: false, botActive: true, botKillReason: "", botProvider: "OmniOFM Bot" },
  { id: "t4", fan: "danny_r", creatorId: "c3", platform: "stacked" as Platform, last: "unlocked it, wow", time: "32m", unread: 0, spend: 2410, tags: ["Whale"], handoff: false, online: true, botActive: false, botKillReason: "Human replied", botProvider: "External Bot" },
  { id: "t5", fan: "chris.p", creatorId: "c4", platform: "onlyfans" as Platform, last: "can you do a custom?", time: "1h", unread: 3, spend: 640, tags: ["Customs"], handoff: true, online: false, botActive: false, botKillReason: "Spend ≥ $500", botProvider: "External Bot" },
  { id: "t6", fan: "sam_lee", creatorId: "c2", platform: "fanvue" as Platform, last: "good morning ☀️", time: "2h", unread: 0, spend: 0, tags: ["Time waster"], handoff: false, online: false, botActive: true, botKillReason: "", botProvider: "OmniOFM Bot" },
]

export const messages = [
  { id: "m1", from: "fan", text: "hey gorgeous, just got home 😊", time: "9:41 PM" },
  { id: "m2", from: "bot", text: "Welcome back! I was hoping you'd show up tonight 💕", time: "9:41 PM" },
  { id: "m3", from: "fan", text: "did you post anything new today?", time: "9:42 PM" },
  { id: "m4", from: "creator", text: "I took a whole new set this afternoon… want a sneak peek?", time: "9:43 PM", ppv: { title: "Sunset Set (12 pics)", price: 25, unlocked: true } },
  { id: "m5", from: "fan", text: "unlocked it 🔥 you there babe? 👀", time: "9:45 PM" },
]

export type Message = { id: string; from: "fan" | "bot" | "creator"; text: string; time: string; ppv?: { title: string; price: number; unlocked: boolean } }

// Messages per conversation id (demo data)
export const threads: Record<string, Message[]> = {
  t1: messages as Message[],
  t2: [
    { id: "a1", from: "fan", text: "saw your story, that beach pic 😍", time: "9:20 PM" },
    { id: "a2", from: "bot", text: "Aww thank you! There's a whole set from that day 🌊", time: "9:20 PM" },
    { id: "a3", from: "fan", text: "how much for the beach set?", time: "9:24 PM" },
  ],
  t3: [
    { id: "b1", from: "fan", text: "hey", time: "8:50 PM" },
    { id: "b2", from: "bot", text: "Hey you! Sent you something special 💕", time: "8:51 PM", ppv: { title: "Mirror Selfies (8 pics)", price: 15, unlocked: false } },
  ],
  t4: [
    { id: "c1", from: "creator", text: "made this one just for my favorites 😏", time: "8:30 PM", ppv: { title: "Pool Day (15 pics)", price: 30, unlocked: true } },
    { id: "c2", from: "fan", text: "unlocked it, wow", time: "8:41 PM" },
  ],
  t5: [
    { id: "d1", from: "fan", text: "do you do customs?", time: "7:58 PM" },
    { id: "d2", from: "fan", text: "like a video saying my name", time: "7:59 PM" },
    { id: "d3", from: "fan", text: "can you do a custom?", time: "8:12 PM" },
  ],
  t6: [
    { id: "e1", from: "fan", text: "good morning ☀️", time: "7:02 AM" },
  ],
}

export const vault = [
  { id: "v1", title: "Sunset Set", type: "image", count: 12, price: 25, tags: ["beach", "tier-2"], conv: 38, creatorId: "c1", owned: true },
  { id: "v2", title: "Mirror Selfies", type: "image", count: 8, price: 15, tags: ["casual", "tier-1"], conv: 44, creatorId: "c1", owned: false },
  { id: "v3", title: "Gym Session", type: "video", count: 1, price: 35, tags: ["fitness", "tier-3"], conv: 29, creatorId: "c1", owned: false },
  { id: "v4", title: "Lingerie Try-on", type: "video", count: 1, price: 50, tags: ["premium", "tier-3"], conv: 22, creatorId: "c2", owned: false },
  { id: "v5", title: "Morning Coffee", type: "image", count: 5, price: 10, tags: ["casual", "tier-1"], conv: 51, creatorId: "c2", owned: false },
  { id: "v6", title: "Pool Day", type: "image", count: 15, price: 30, tags: ["beach", "tier-2"], conv: 33, creatorId: "c3", owned: false },
  { id: "v7", title: "Bedroom BTS", type: "video", count: 1, price: 45, tags: ["premium"], conv: 26, creatorId: "c4", owned: false },
  { id: "v8", title: "Outfit Check", type: "image", count: 6, price: 12, tags: ["casual"], conv: 47, creatorId: "c3", owned: false },
]

export const scripts = [
  { id: "s1", shortcut: "/welcome", category: "Opener", body: "Hey babe, so happy you're here 💕 what made you subscribe?", price: null },
  { id: "s2", shortcut: "/tease", category: "Upsell", body: "I just took something you're gonna love… want a peek? 😏", price: 15 },
  { id: "s3", shortcut: "/bundle", category: "Upsell", body: "Since you're one of my favs, I'll do both sets for $40 tonight only", price: 40 },
  { id: "s4", shortcut: "/renew", category: "Retention", body: "I noticed your sub ends soon 🥺 stay for one more month?", price: null },
]

export const campaigns = [
  { id: "mc1", name: "Weekend PPV drop", creator: "Ava Monroe", segment: "Spent > $100", sent: 1240, unlocked: 312, revenue: 7800, status: "Sent", when: "Nov 22, 8:00 PM" },
  { id: "mc2", name: "Win-back expired", creator: "Luna Hart", segment: "Expired 30d", sent: 860, unlocked: 74, revenue: 1110, status: "Scheduled", when: "Nov 27, 7:00 PM" },
  { id: "mc3", name: "Thanksgiving bundle", creator: "All creators", segment: "All subs", sent: 0, unlocked: 0, revenue: 0, status: "Draft", when: "—" },
]

export const team = [
  { name: "Ryan Ellenburg", email: "ryan@agency.com", role: "Owner", creators: "All", status: "Active" },
  { name: "Sara Patel", email: "sara@agency.com", role: "Admin", creators: "All", status: "Active" },
  { name: "Mia Torres", email: "mia@agency.com", role: "Chatter", creators: "Ava, Ivy", status: "On shift" },
  { name: "Jay Brooks", email: "jay@agency.com", role: "Chatter", creators: "Ava, Luna", status: "On shift" },
  { name: "Kai Nguyen", email: "kai@agency.com", role: "Manager", creators: "Sofia, Ivy", status: "Offline" },
  { name: "—", email: "new.chatter@gmail.com", role: "Chatter", creators: "Luna", status: "Invited" },
]

export const chatterStats = [
  { name: "Mia Torres", msgs: 1820, resp: "48s", ppvSent: 210, ppvUnlocked: 74, revenue: 9420, hours: 42 },
  { name: "Jay Brooks", msgs: 1544, resp: "1m 12s", ppvSent: 188, ppvUnlocked: 51, revenue: 6870, hours: 38 },
  { name: "Kai Nguyen", msgs: 960, resp: "1m 40s", ppvSent: 96, ppvUnlocked: 22, revenue: 3150, hours: 24 },
]

export const revenueSeries = [
  { day: "Nov 12", subs: 2100, tips: 640, ppv: 2950 }, { day: "Nov 13", subs: 2050, tips: 520, ppv: 3120 },
  { day: "Nov 14", subs: 2240, tips: 810, ppv: 3480 }, { day: "Nov 15", subs: 2310, tips: 930, ppv: 4210 },
  { day: "Nov 16", subs: 2290, tips: 1100, ppv: 4890 }, { day: "Nov 17", subs: 2180, tips: 700, ppv: 3370 },
  { day: "Nov 18", subs: 2210, tips: 610, ppv: 3010 }, { day: "Nov 19", subs: 2350, tips: 720, ppv: 3550 },
  { day: "Nov 20", subs: 2400, tips: 860, ppv: 3820 }, { day: "Nov 21", subs: 2470, tips: 1020, ppv: 4470 },
  { day: "Nov 22", subs: 2520, tips: 1310, ppv: 5260 }, { day: "Nov 23", subs: 2480, tips: 1180, ppv: 4980 },
  { day: "Nov 24", subs: 2550, tips: 900, ppv: 3960 }, { day: "Nov 25", subs: 2610, tips: 970, ppv: 4140 },
]

export type ConnectionItem = {
  name: string
  desc: string
  method: string
  status: string
  account: string
  synced: string
}

export const connections: { group: string; items: ConnectionItem[] }[] = [
  { group: "Creator platforms", items: [
    { name: "Fanvue", desc: "Agency login (auto-syncs all creators) or solo OAuth", method: "OAuth 2.0", status: "Connected", account: "Suncoast Agency (2 creators)", synced: "Live" },
    { name: "Stacked", desc: "DMs, PPV & earnings for Stacked creators", method: "OAuth / API key", status: "Connected", account: "@sofiareyes", synced: "4 min ago" },
    { name: "Telegram", desc: "Inbound-first DM funnel & VIP bots", method: "Bot token", status: "Not connected", account: "", synced: "" },
    { name: "OnlyFans", desc: "Approved vendor bridge (pending vendor selection)", method: "Vendor API", status: "Coming soon", account: "", synced: "" },
  ]},
  { group: "Chat automation", items: [
    { name: "OmniOFM Chatbot", desc: "AI auto-replies, kill rules, handoffs & credits", method: "Service token", status: "Connected", account: "Workspace bound", synced: "Live" },
    { name: "External chatbot", desc: "Plug in any third-party bot via webhook bridge", method: "Webhook", status: "Not connected", account: "", synced: "" },
  ]},
  { group: "Ops & quality", items: [
    { name: "Agency QC", desc: "Chatter shifts, HQ hours, QA scores", method: "Service token", status: "Connected", account: "fanvue-agency-qc", synced: "10 min ago" },
    { name: "Intro follow-ups", desc: "New subscriber follow-up status", method: "Webhook", status: "Error", account: "fanvue-intro-followups", synced: "3 h ago" },
  ]},
  { group: "Media & traffic", items: [
    { name: "NiRepurpose Pro", desc: "Push cleaned assets to the vault", method: "API key", status: "Coming soon", account: "", synced: "" },
    { name: "USA Phones / Proxies", desc: "Account health and traffic attribution", method: "API key", status: "Coming soon", account: "", synced: "" },
  ]},
]

export const usd = (n: number) => "$" + n.toLocaleString("en-US")
export const creatorById = (id: string) => creators.find((c) => c.id === id)!
export const initials = (s: string) => s.replace(/[^a-zA-Z ]/g, "").split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase() || "?"
