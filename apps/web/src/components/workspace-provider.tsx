"use client"

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { Loader2, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { api, ApiError, roleLabel, type User, type Workspace } from "@/lib/api"
import { clearInboxCache } from "@/lib/inbox-cache"

type Ctx = { user: User; workspace: Workspace; workspaces: Workspace[]; superAdmin: boolean; reload: () => void }

const WorkspaceContext = createContext<Ctx | null>(null)
export function useWorkspace() {
  const ctx = useContext(WorkspaceContext)
  if (!ctx) throw new Error("useWorkspace must be used inside WorkspaceProvider")
  return ctx
}

type LoadState =
  | { status: "loading"; ws: string }
  | { status: "ready"; ws: string; ctx: Omit<Ctx, "reload"> }
  | { status: "missing"; ws: string; workspaces?: Workspace[]; email?: string }
  | { status: "error"; ws: string; message: string }

const isTransient = (e: unknown) => !(e instanceof ApiError) || e.status >= 500 || e.status === 429

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal.addEventListener("abort", () => { clearTimeout(t); reject(new DOMException("Aborted", "AbortError")) }, { once: true })
  })
}

// Loads the signed-in user + workspace.
export function WorkspaceProvider({ ws, children }: { ws: string; children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const pathnameRef = useRef(pathname)
  pathnameRef.current = pathname

  const [state, setState] = useState<LoadState>({ status: "loading", ws })
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {

    const ctrl = new AbortController()
    const load = async () => {
      const fetchBoth = () =>
        Promise.all([
          api<{ user: User; workspaces: Workspace[]; superAdmin?: boolean }>("/me", { signal: ctrl.signal }),
          api<Workspace>(`/w/${encodeURIComponent(ws)}`, { signal: ctrl.signal }),
        ])
      try {
        return await fetchBoth()
      } catch (e) {
        if (ctrl.signal.aborted || !isTransient(e)) throw e
        await sleep(400, ctrl.signal)
        return await fetchBoth()
      }
    }

    setState((prev) => (prev.status === "ready" && prev.ws === ws ? prev : { status: "loading", ws }))

    load()
      .then(([me, workspace]) => {
        if (ctrl.signal.aborted) return
        setState({ status: "ready", ws, ctx: { user: me.user, workspaces: me.workspaces, superAdmin: !!me.superAdmin, workspace } })
      })
      .catch(async (e) => {
        if (ctrl.signal.aborted) return
        if (e instanceof ApiError && e.status === 401) {
          router.replace(`/login?next=${encodeURIComponent(pathnameRef.current)}`)
          return
        }
        if (e instanceof ApiError && e.status === 403 && e.message.startsWith("Only admins")) {
          setState({ status: "error", ws, message: e.message })
          return
        }
        if (e instanceof ApiError && (e.status === 404 || e.status === 403)) {
          const me = await api<{ user: User; workspaces: Workspace[] }>("/me", { signal: ctrl.signal }).catch(() => null)
          if (ctrl.signal.aborted) return
          setState({ status: "missing", ws, workspaces: me?.workspaces, email: me?.user.email })
          return
        }
        setState((prev) => {
          if (prev.status === "ready" && prev.ws === ws) return prev
          const message = e instanceof Error && e.message ? e.message : "Could not reach the server"
          return { status: "error", ws, message }
        })
      })

    return () => ctrl.abort()
  }, [ws, router, version])

  const active = state.ws === ws ? state : { status: "loading" as const, ws }

  if (active.status === "missing")
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-4 text-sm">
        <p className="font-medium">Workspace not found</p>
        {active.email && (
          <p className="text-xs text-muted-foreground">
            You&apos;re signed in as {active.email}, which isn&apos;t a member of &ldquo;{ws}&rdquo;.
          </p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-3 text-muted-foreground">
          {active.workspaces?.[0] && (
            <Link href={`/crm/${active.workspaces[0].slug}`} className="underline">
              Open {active.workspaces[0].name}
            </Link>
          )}
          <Link href="/crm/new" className="underline">Create a workspace</Link>
          <button type="button" onClick={reload} className="underline">Retry</button>
          <button
            type="button"
            className="underline"
            onClick={async () => {
              clearInboxCache()
              await api("/auth/logout", { method: "POST" }).catch(() => {})
              router.push(`/login?next=${encodeURIComponent(pathname)}`)
            }}
          >
            Switch account
          </button>
        </div>
      </div>
    )

  if (active.status === "error")
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-4 text-sm">
        <p className="font-medium">Could not load workspace</p>
        <p className="text-xs text-muted-foreground">{active.message}</p>
        <Button size="sm" variant="outline" onClick={reload}>
          <RefreshCw /> Try again
        </Button>
      </div>
    )

  if (active.status !== "ready")
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </div>
    )

  const viewer = active.ctx.user
  const role = roleLabel[active.ctx.workspace.role] ?? active.ctx.workspace.role
  return (
    <WorkspaceContext.Provider value={{ ...active.ctx, reload }}>
      {children}
      {viewer.impersonatedBy && (
        <div className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border bg-amber-100 px-4 py-2 text-xs text-amber-950 shadow-lg">
          <span>
            Logged in as <b>{viewer.name || viewer.email}</b> ({role})
          </span>
          <Button
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={async () => {
              clearInboxCache()
              const r = await api<{ signedOut?: boolean }>("/auth/impersonate/exit", { method: "POST" }).catch(() => null)
              window.location.href = r?.signedOut ? "/login" : `/crm/${ws}/team`
            }}
          >
            Exit
          </Button>
        </div>
      )}
    </WorkspaceContext.Provider>
  )
}
