import { cookies } from "next/headers"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { AppSidebar } from "@/components/app-sidebar"
import { WorkspaceProvider } from "@/components/workspace-provider"

export default async function WorkspaceLayout({ children, params }: { children: React.ReactNode; params: Promise<{ ws: string }> }) {
  const { ws } = await params
  const cookieStore = await cookies()
  const sidebarCookie = cookieStore.get("sidebar_state")?.value
  const defaultOpen = sidebarCookie ? sidebarCookie === "true" : false

  return (
    <WorkspaceProvider ws={ws}>
      <SidebarProvider defaultOpen={defaultOpen}>
        <AppSidebar ws={ws} />
        <SidebarInset className="min-w-0">{children}</SidebarInset>
      </SidebarProvider>
    </WorkspaceProvider>
  )
}
