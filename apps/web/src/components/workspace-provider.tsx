"use client"

import { createContext, useContext, useEffect, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"
import { api, ApiError, type User, type Workspace } from "@/lib/api"
import { me as mockMe, workspace as mockWs } from "@/lib/mock"

type Ctx = { user: User; workspace: Workspace; workspaces: Workspace[]; reload: () => void }

const demo: Ctx = {
  user: { id: "demo", email: mockMe.email, name: mockMe.name, photoUrl: "", emailVerified: true },
  workspace: { id: "demo", slug: "demo", name: mockWs.name, kind: mockWs.mode, timezone: "UTC", role: "owner" },
  workspaces: [],
  reload: () => {},
}

const WorkspaceContext = createContext<Ctx>(demo)
export const useWorkspace = () => useContext(WorkspaceContext)

// Loads the signed-in user + workspace. /crm/demo stays on mock data.
export function WorkspaceProvider({ ws, children }: { ws: string; children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const [ctx, setCtx] = useState<Ctx | null>(ws === "demo" ? demo : null)
  const [missing, setMissing] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (ws === "demo") return
    const reload = () => setVersion((v) => v + 1)
    Promise.all([api<{ user: User; workspaces: Workspace[] }>("/me"), api<Workspace>(`/w/${encodeURIComponent(ws)}`)])
      .then(([me, workspace]) => setCtx({ user: me.user, workspaces: me.workspaces, workspace, reload }))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) router.replace(`/login?next=${encodeURIComponent(pathname)}`)
        else setMissing(true)
      })
  }, [ws, router, pathname, version])

  if (missing)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-2 text-sm">
        <p className="font-medium">Workspace not found</p>
        <Link href="/crm/new" className="text-muted-foreground underline">Create a workspace</Link>
      </div>
    )
  if (!ctx)
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </div>
    )
  return <WorkspaceContext.Provider value={ctx}>{children}</WorkspaceContext.Provider>
}
