"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import {
  BarChart3, ChevronsUpDown, CreditCard, Image as ImageIcon, Inbox, LayoutDashboard, LogOut, Megaphone, Plug, Settings, Users,
} from "lucide-react"
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarMenu, SidebarMenuBadge,
  SidebarMenuButton, SidebarMenuItem, SidebarRail,
} from "@/components/ui/sidebar"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { initials } from "@/lib/mock"
import { api } from "@/lib/api"
import { clearInboxCache } from "@/lib/inbox-cache"
import { useWorkspace } from "@/components/workspace-provider"

export function AppSidebar({ ws }: { ws: string }) {
  const pathname = usePathname()
  const router = useRouter()
  const { user, workspace, workspaces, reload } = useWorkspace()
  const toggleShift = async () => {
    await api(`/w/${workspace.slug}/shift`, { method: "POST", body: { on: !workspace.onShift } }).catch(() => {})
    reload()
  }
  const logout = async () => {
    clearInboxCache()
    await api("/auth/logout", { method: "POST" }).catch(() => {})
    router.push("/login")
  }
  const base = `/crm/${ws}`
  const groups = [
    { label: "Workspace", items: [
      { title: "Overview", url: base, icon: LayoutDashboard },
      { title: "Inbox", url: `${base}/inbox`, icon: Inbox, badge: 6 },
      { title: "Vault", url: `${base}/vault`, icon: ImageIcon },
      { title: "Campaigns", url: `${base}/campaigns`, icon: Megaphone },
      { title: "Analytics", url: `${base}/analytics`, icon: BarChart3 },
    ]},
    { label: "Manage", items: [
      { title: "Connections", url: `${base}/connections`, icon: Plug },
      { title: "Team", url: `${base}/team`, icon: Users },
      { title: "Billing", url: `${base}/billing`, icon: CreditCard },
      { title: "Settings", url: `${base}/settings`, icon: Settings },
    ]},
  ]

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
              <DropdownMenuContent className="w-56" align="start">
                <DropdownMenuLabel className="text-xs text-muted-foreground">Workspaces</DropdownMenuLabel>
                {(workspaces.length ? workspaces : [workspace]).map((w) => (
                  <DropdownMenuItem key={w.id} asChild><Link href={`/crm/${w.slug}`}>{w.name}</Link></DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild><Link href="/crm/new">+ New workspace</Link></DropdownMenuItem>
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
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg">
                  <Avatar className="size-8 rounded-lg"><AvatarFallback className="rounded-lg">{initials(user.name || user.email)}</AvatarFallback></Avatar>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium">{user.name || user.email}</span>
                    <span className="truncate text-xs text-muted-foreground">{user.email}</span>
                  </div>
                  <ChevronsUpDown className="ml-auto" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-56">
                <DropdownMenuLabel>My account</DropdownMenuLabel>
                {workspace.id !== "demo" && (
                  <DropdownMenuItem onSelect={toggleShift}>{workspace.onShift ? "End shift (clock out)" : "Start shift (clock in)"}</DropdownMenuItem>
                )}
                <DropdownMenuItem asChild><Link href={`${base}/settings`}>Settings</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link href={`${base}/billing`}>Billing</Link></DropdownMenuItem>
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
