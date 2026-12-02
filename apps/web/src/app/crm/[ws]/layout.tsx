import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { AppSidebar } from "@/components/app-sidebar"
import { WorkspaceProvider } from "@/components/workspace-provider"
import { BottomTabs } from "@/components/bottom-tabs"

export default async function WorkspaceLayout({ children, params }: { children: React.ReactNode; params: Promise<{ ws: string }> }) {
  const { ws } = await params

  return (
    <WorkspaceProvider ws={ws}>
      <SidebarProvider defaultOpen={false}>
        <AppSidebar ws={ws} />
        <SidebarInset className="min-w-0 pb-[var(--tabs-h)]">{children}</SidebarInset>
        <BottomTabs ws={ws} />
      </SidebarProvider>
    </WorkspaceProvider>
  )
}
