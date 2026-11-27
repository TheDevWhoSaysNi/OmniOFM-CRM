// In-memory + localStorage cache for the live inbox so chats and messages render
// immediately on load/switch and stay resilient across refreshes and brief outages.

const memChats = new Map<string, unknown[]>()
const memMsgs = new Map<string, unknown[]>()

const CHAT_PREFIX = "crm-chats:"
const MSG_PREFIX = "crm-msgs:"

export const chatCacheKey = (ws: string, filter: string, creator: string) =>
  `${CHAT_PREFIX}${ws}:${filter}:${creator}`

export const msgCacheKey = (ws: string, convId: string) =>
  `${MSG_PREFIX}${ws}:${convId}`

function readStorage<T>(key: string): T | null {
  if (typeof window === "undefined") return null
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function writeStorage(key: string, value: unknown) {
  if (typeof window === "undefined") return
  const serialized = JSON.stringify(value)
  try {
    localStorage.setItem(key, serialized)
  } catch {
    // Storage quota hit: evict cached message threads first and retry once.
    try {
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith(MSG_PREFIX)) localStorage.removeItem(k)
      }
      localStorage.setItem(key, serialized)
    } catch {
      // Private browsing or storage unavailable.
    }
  }
}

export function readCachedChats<T>(ws: string, filter: string, creator: string): T[] | null {
  const key = chatCacheKey(ws, filter, creator)
  return (memChats.get(key) as T[] | undefined) ?? readStorage<T[]>(key)
}

export function saveCachedChats<T>(ws: string, filter: string, creator: string, rows: T[]) {
  const key = chatCacheKey(ws, filter, creator)
  memChats.set(key, rows)
  writeStorage(key, rows.slice(0, 100))
}

export function updateCachedChatsInWorkspace<T>(ws: string, updater: (rows: T[]) => T[]) {
  const prefix = `${CHAT_PREFIX}${ws}:`
  for (const [key, rows] of memChats.entries()) {
    if (!key.startsWith(prefix)) continue
    const next = updater(rows as T[])
    memChats.set(key, next)
    writeStorage(key, next.slice(0, 100))
  }
  if (typeof window === "undefined") return
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix) || memChats.has(key)) continue
      const existing = readStorage<T[]>(key)
      if (!existing) continue
      const next = updater(existing)
      memChats.set(key, next)
      writeStorage(key, next.slice(0, 100))
    }
  } catch {
    // Ignore storage access errors.
  }
}

export function readCachedMsgs<T>(ws: string, convId: string): T[] | null {
  const key = msgCacheKey(ws, convId)
  return (memMsgs.get(key) as T[] | undefined) ?? readStorage<T[]>(key)
}

export function saveCachedMsgs<T>(ws: string, convId: string, rows: T[]) {
  const key = msgCacheKey(ws, convId)
  memMsgs.set(key, rows)
  writeStorage(key, rows.slice(-200))
}

export function clearInboxCache() {
  memChats.clear()
  memMsgs.clear()
  if (typeof window === "undefined") return
  try {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith(CHAT_PREFIX) || k.startsWith(MSG_PREFIX)) {
        localStorage.removeItem(k)
      }
    }
  } catch {
    // Ignore private mode / storage errors.
  }
}
