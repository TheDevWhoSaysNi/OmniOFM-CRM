// Same-origin calls; Next rewrites /api/* to the Go API. Session lives in an httpOnly cookie.
export class ApiError extends Error {
  constructor(public status: number, message: string, public data: Record<string, unknown> = {}) {
    super(message)
  }
}

export async function api<T = unknown>(path: string, init?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T> {
  const res = await fetch(`/api/crm${path}`, {
    method: init?.method ?? "GET",
    credentials: "same-origin",
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
    signal: init?.signal,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, data.error ?? "Request failed", data)
  return data as T
}

export type User = {
  id: string; email: string; name: string; photoUrl: string; emailVerified: boolean
  impersonatedBy?: string; impersonatorName?: string
}
export type Workspace = {
  id: string
  slug: string
  name: string
  kind: "agency" | "creator"
  timezone: string
  role: string
  onShift?: boolean
  creatorCount?: number
  memberCount?: number
}
export type Role = "owner" | "admin" | "management" | "member"
export const roleRank: Record<string, number> = { member: 1, management: 2, admin: 3, owner: 4 }
export const roleLabel: Record<string, string> = { owner: "Owner", admin: "Admin", management: "Management", member: "Member" }
