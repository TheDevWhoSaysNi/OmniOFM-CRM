"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Bell } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { api } from "@/lib/api"
import { useWorkspace } from "@/components/workspace-provider"

type Item = { id: string; kind: string; title: string; body: string; link: string; read: boolean; createdAt: string }

export function NotificationBell() {
  const { workspace } = useWorkspace()
  const router = useRouter()
  const base = `/w/${workspace.slug}/notifications`
  const [items, setItems] = useState<Item[]>([])
  const [unread, setUnread] = useState(0)

  const load = useCallback(() => {
    api<{ items: Item[]; unread: number }>(base).then((d) => { setItems(d.items); setUnread(d.unread) }).catch(() => {})
  }, [base])

  useEffect(() => {
    load()
    const t = setInterval(load, 20000)
    return () => clearInterval(t)
  }, [load])

  const markRead = (id?: string) => api(`${base}/read`, { method: "POST", body: { id: id ?? "" } }).then(load).catch(() => {})

  return (
    <Popover onOpenChange={(o) => o && load()}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative size-8" aria-label="CRM notifications" title="CRM notifications (team activity)">
          <Bell />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-semibold text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-sm font-semibold">CRM notifications</span>
          {unread > 0 && <button className="text-xs text-muted-foreground hover:text-foreground" onClick={() => markRead()}>Mark all read</button>}
        </div>
        <div className="max-h-96 overflow-y-auto">
          {items.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">Nothing yet.</p>}
          {items.map((n) => (
            <button
              key={n.id}
              className="flex w-full gap-2 border-b px-3 py-2.5 text-left last:border-0 hover:bg-accent"
              onClick={() => { if (!n.read) markRead(n.id); if (n.link) router.push(`/crm/${workspace.slug}${n.link}`) }}
            >
              <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read ? "bg-transparent" : "bg-brand"}`} />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{n.title}</span>
                {n.body && <span className="block truncate text-xs text-muted-foreground">{n.body}</span>}
                <span className="block text-[11px] text-muted-foreground">{new Date(n.createdAt).toLocaleString()}</span>
              </span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
