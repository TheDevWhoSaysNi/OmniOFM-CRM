"use client"

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { GripVertical, Loader2, Maximize2, Minimize2, RefreshCw } from "lucide-react"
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
        <ImpersonationBanner name={viewer.name || viewer.email} role={role} ws={ws} />
      )}
    </WorkspaceContext.Provider>
  )
}

function ImpersonationBanner({ name, role, ws }: { name: string; role: string; ws: string }) {
  const [collapsed, setCollapsed] = useState(false)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null)

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y }
  }
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    setPos({
      x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
    })
  }
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    dragRef.current = null
    e.currentTarget.releasePointerCapture(e.pointerId)
  }

  const exit = async () => {
    clearInboxCache()
    const r = await api<{ signedOut?: boolean }>("/auth/impersonate/exit", { method: "POST" }).catch(() => null)
    window.location.href = r?.signedOut ? "/login" : `/crm/${ws}/team`
  }

  return (
    <div
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      style={{ transform: `translate(calc(-50% + ${pos.x}px), ${pos.y}px)` }}
      className="fixed bottom-4 left-1/2 z-50 flex cursor-grab touch-none select-none items-center gap-2 rounded-full border bg-amber-100 px-3 py-1.5 text-xs text-amber-950 shadow-lg active:cursor-grabbing"
    >
      <GripVertical className="size-3.5 shrink-0 text-amber-700/70" />
      {collapsed ? (
        <>
          <span className="font-semibold">{name}</span>
          <button
            type="button"
            title="Expand banner"
            aria-label="Expand banner"
            onClick={() => setCollapsed(false)}
            className="rounded-full p-1 hover:bg-amber-200/80"
          >
            <Maximize2 className="size-3" />
          </button>
        </>
      ) : (
        <>
          <span>
            Logged in as <b>{name}</b> ({role})
          </span>
          <Button size="sm" className="h-6 px-2 text-xs" onClick={exit}>
            Exit
          </Button>
          <button
            type="button"
            title="Collapse banner"
            aria-label="Collapse banner"
            onClick={() => setCollapsed(true)}
            className="rounded-full p-1 hover:bg-amber-200/80"
          >
            <Minimize2 className="size-3" />
          </button>
        </>
      )}
    </div>
  )
}
