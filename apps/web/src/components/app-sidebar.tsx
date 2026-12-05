"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useRef, useState, type ElementType } from "react"
import {
  BarChart3, Bot, CalendarClock, Check, ChevronsUpDown, Clock, CreditCard, Image as ImageIcon, Inbox, Link2, LayoutDashboard, LogOut, Megaphone, MessagesSquare, Palette, Plus, Settings, ShieldCheck, UserSearch, Plug, Split, Star, Users,
} from "lucide-react"
import { toast } from "sonner"
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarMenu, SidebarMenuBadge,
  SidebarMenuButton, SidebarMenuItem, SidebarRail,
} from "@/components/ui/sidebar"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ThemeMenuItems, ThemeToggle } from "@/components/theme-toggle"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { initials } from "@/lib/utils"
import { api, roleLabel, roleRank } from "@/lib/api"
import { clearInboxCache } from "@/lib/inbox-cache"
import { useWorkspace } from "@/components/workspace-provider"
import { useChatbotCredits } from "@/hooks/use-credits"

type NavItem = { title: string; url: string; icon: ElementType; min?: "management" | "admin"; badge?: number }

export function AppSidebar({ ws }: { ws: string }) {
  const pathname = usePathname()
  const router = useRouter()
  const { user, workspace, workspaces, superAdmin, reload } = useWorkspace()
  const credits = useChatbotCredits()
  const [shiftPending, setShiftPending] = useState(false)
  const toggleShift = async () => {
    if (shiftPending) return
    const next = !workspace.onShift
    setShiftPending(true)
    try {
      await api(`/w/${workspace.slug}/shift`, { method: "POST", body: { on: next } })
      reload()
      toast.success(next ? "Clocked in — shift started" : "Clocked out — shift ended")
    } catch {
      toast.error("Could not update shift")
    } finally {
      setShiftPending(false)
    }
  }
  // While on shift, tell the server once a minute if the chatter really used the app (mouse, keys, scroll).
  // The server closes the shift after 10 idle minutes, at the last activity. onShift:false means that happened.
  const activeRef = useRef(false)
  useEffect(() => {
    if (!workspace.onShift) return
    const mark = () => { activeRef.current = true }
    const events = ["mousemove", "keydown", "click", "scroll", "touchstart"] as const
    events.forEach((e) => window.addEventListener(e, mark, { passive: true }))
    activeRef.current = true
    const t = setInterval(async () => {
      if (!activeRef.current) return
      activeRef.current = false
      try {
        const r = await api<{ onShift: boolean }>(`/w/${workspace.slug}/shift/ping`, { method: "POST" })
        if (!r.onShift) { toast.info("You were clocked out after 10 minutes without activity"); reload() }
      } catch {}
    }, 60_000)
    return () => { events.forEach((e) => window.removeEventListener(e, mark)); clearInterval(t) }
  }, [workspace.onShift, workspace.slug, reload])
  const logout = async () => {
    clearInboxCache()
    await api("/auth/logout", { method: "POST" }).catch(() => {})
    router.push("/login")
  }
  const base = `/crm/${ws}`
  const subRoute = pathname.startsWith(base) ? pathname.slice(base.length) : ""
  // Pages a role can't use are hidden from the nav; direct URLs still show the page's own notice.
  const routeMin: [string, "management" | "admin"][] = [
    ["/campaigns", "management"], ["/creators", "management"], ["/vault", "management"], ["/team", "management"], ["/settings", "management"], ["/analytics", "management"],
    ["/messages-dashboard", "management"], ["/spenders", "management"], ["/links", "management"],
    ["/connections", "admin"], ["/billing", "admin"], ["/tip-credit", "admin"],
  ]
  const workspaceHref = (target: typeof workspace) => {
    const rank = roleRank[target.role] ?? 0
    const blocked = routeMin.some(([path, min]) => subRoute.startsWith(path) && rank < roleRank[min])
    return blocked ? `/crm/${target.slug}` : `/crm/${target.slug}${subRoute}`
  }
  const rank = roleRank[workspace.role] ?? 0
  const visible = (list: NavItem[]) => list.filter((i) => !i.min || rank >= roleRank[i.min])
  const groups = [
    { label: "Workspace", items: visible([
      { title: "Overview", url: base, icon: LayoutDashboard, min: "management" },
      { title: "Inbox", url: `${base}/inbox`, icon: Inbox, badge: 6 },
      { title: "Creators", url: `${base}/creators`, icon: Star, min: "management" },
      { title: "Vault", url: `${base}/vault`, icon: ImageIcon, min: "management" },
      { title: "Campaigns", url: `${base}/campaigns`, icon: Megaphone, min: "management" },
      { title: "Schedule", url: `${base}/schedule`, icon: CalendarClock },
      { title: "Analytics", url: `${base}/analytics`, icon: BarChart3, min: "management" },
      { title: "Message dashboard", url: `${base}/messages-dashboard`, icon: MessagesSquare, min: "management" },
      { title: "Spender report", url: `${base}/spenders`, icon: UserSearch, min: "management" },
      { title: "Tracking links", url: `${base}/links`, icon: Link2, min: "management" },
    ])},
    { label: "Manage", items: visible([
      { title: "Connections", url: `${base}/connections`, icon: Plug, min: "admin" },
      { title: "Tip credit", url: `${base}/tip-credit`, icon: Split, min: "admin" },
    ])},
  ].filter((g) => g.items.length > 0)

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg">
                  <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-brand text-brand-foreground font-display font-bold">{workspace.name[0]?.toUpperCase()}</div>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-semibold">{workspace.name}</span>
                    <span className="truncate text-xs text-muted-foreground">{workspace.kind === "agency" ? "Agency" : "Solo creator"} · <span className="capitalize">{workspace.role}</span></span>
                  </div>
                  <ChevronsUpDown className="ml-auto" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-72" align="start">
                <DropdownMenuLabel className="text-xs text-muted-foreground">Workspaces</DropdownMenuLabel>
                {(workspaces.length ? workspaces : [workspace]).map((w) => {
                  const active = w.id === workspace.id
                  const creatorsCount = w.creatorCount ?? 0
                  const membersCount = w.memberCount ?? 0
                  return (
                    <DropdownMenuItem key={w.id} asChild className="items-start gap-2.5 py-2">
                      <Link href={workspaceHref(w)}>
                        <div className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md font-display text-xs font-bold ${active ? "bg-brand text-brand-foreground" : "bg-muted text-muted-foreground"}`}>
                          {w.name[0]?.toUpperCase()}
                        </div>
                        <div className="grid flex-1 gap-0.5 text-left leading-tight">
                          <span className="truncate font-medium">{w.name}</span>
                          <span className="truncate text-xs text-muted-foreground">
                            {w.kind === "agency" ? "Agency" : "Solo creator"} · {roleLabel[w.role] ?? w.role}
                          </span>
                          <span className="truncate text-xs text-muted-foreground">
                            {creatorsCount} {creatorsCount === 1 ? "creator" : "creators"} · {membersCount} {membersCount === 1 ? "member" : "members"}
                          </span>
                          <span className="truncate font-mono text-[11px] text-muted-foreground/80">
                            /{w.slug}{w.timezone ? ` · ${w.timezone}` : ""}
                          </span>
                        </div>
                        {active && <Check className="mt-1 size-4 shrink-0 text-brand" />}
                      </Link>
                    </DropdownMenuItem>
                  )
                })}
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/crm/new"><Plus className="size-4" /> New workspace</Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {groups.map((g) => (
          <SidebarGroup key={g.label}>
            <SidebarGroupLabel>{g.label}</SidebarGroupLabel>
            <SidebarMenu>
              {g.items.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild tooltip={item.title} isActive={item.url === base ? pathname === base : pathname.startsWith(item.url)} className="data-[active=true]:[&>svg]:text-brand">
                    <Link href={item.url}><item.icon /><span>{item.title}</span></Link>
                  </SidebarMenuButton>
                  {"badge" in item && item.badge ? <SidebarMenuBadge className="bg-brand text-brand-foreground rounded-full font-data">{item.badge}</SidebarMenuBadge> : null}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <div className="flex items-center justify-between px-2 group-data-[collapsible=icon]:hidden">
          <span className="text-xs text-muted-foreground">Theme</span>
          <ThemeToggle className="size-7" />
        </div>
        {credits !== null && (
          <>
            <Link href={`${base}/billing`} className="mx-1 rounded-lg border bg-sidebar-accent/40 p-3 hover:bg-sidebar-accent group-data-[collapsible=icon]:hidden">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Bot className="size-3.5" /> Chatbot credits</div>
              <div className={`font-data text-xl font-bold ${credits < 500 ? "text-destructive" : ""}`}>{credits.toLocaleString()}</div>
              <div className="text-xs text-muted-foreground">{credits < 500 ? "Running low · top up" : "Click to top up"}</div>
            </Link>
            <SidebarMenu className="hidden group-data-[collapsible=icon]:block">
              <SidebarMenuItem>
                <SidebarMenuButton asChild tooltip={`${credits.toLocaleString()} chatbot credits`}>
                  <Link href={`${base}/billing`} className={credits < 500 ? "text-destructive" : ""}>
                    <Bot />
                    <span>{credits.toLocaleString()} credits</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </>
        )}
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg">
                  <div className="relative">
                    <Avatar className="size-8 rounded-lg"><AvatarFallback className="rounded-lg">{initials(user.name || user.email)}</AvatarFallback></Avatar>
                    {workspace.onShift && (
                      <span title="On shift" className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-emerald-500 ring-2 ring-sidebar" />
                    )}
                  </div>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium">{user.name || user.email}</span>
                    <span className="truncate text-xs text-muted-foreground">{workspace.onShift ? "On shift" : user.email}</span>
                  </div>
                  <ChevronsUpDown className="ml-auto" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-60">
                <DropdownMenuLabel className="p-0 font-normal">
                  <div className="flex items-center gap-2 px-1.5 py-1.5 text-left text-sm">
                    <Avatar className="size-8 rounded-lg"><AvatarFallback className="rounded-lg">{initials(user.name || user.email)}</AvatarFallback></Avatar>
                    <div className="grid flex-1 text-left text-sm leading-tight">
                      <span className="truncate font-medium">{user.name || user.email}</span>
                      <span className="truncate text-xs text-muted-foreground">{user.email}</span>
                    </div>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={toggleShift} disabled={shiftPending} className="justify-between">
                  <span className="flex items-center gap-2">
                    <Clock className={workspace.onShift ? "text-emerald-500" : undefined} />
                    <span>{workspace.onShift ? "Clock out" : "Clock in"}</span>
                  </span>
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${workspace.onShift ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-muted text-muted-foreground"}`}>
                    <span className={`size-1.5 rounded-full ${workspace.onShift ? "bg-emerald-500" : "bg-muted-foreground/60"}`} />
                    {workspace.onShift ? "On shift" : "Off shift"}
                  </span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {rank >= roleRank.management && <DropdownMenuItem asChild><Link href={`${base}/settings`}><Settings /> Settings</Link></DropdownMenuItem>}
                {rank >= roleRank.management && <DropdownMenuItem asChild><Link href={`${base}/team`}><Users /> Team</Link></DropdownMenuItem>}
                {rank >= roleRank.admin && (
                  <DropdownMenuItem asChild><Link href={`${base}/billing`}><CreditCard /> Billing</Link></DropdownMenuItem>
                )}
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger><Palette /> Theme</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-36"><ThemeMenuItems /></DropdownMenuSubContent>
                </DropdownMenuSub>
                {superAdmin && (
                  <DropdownMenuItem asChild><Link href="/admin/ai"><ShieldCheck /> Super admin</Link></DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={logout}><LogOut /> Log out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
