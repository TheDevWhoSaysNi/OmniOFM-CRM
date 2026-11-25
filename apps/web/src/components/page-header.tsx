import { Bell, Search } from "lucide-react"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Separator } from "@/components/ui/separator"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export function PageHeader({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
      <h1 className="font-display text-lg font-bold tracking-tight">{title}</h1>
      <div className="ml-auto flex items-center gap-2">
        {children}
        <div className="relative hidden lg:block">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input placeholder="Search fans, creators…" className="h-9 w-56 pl-8" />
        </div>
        <Button variant="ghost" size="icon" className="relative">
          <Bell />
          <span className="absolute top-2 right-2 size-2 rounded-full bg-brand" />
        </Button>
      </div>
    </header>
  )
}

export function PageBody({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-1 flex-col gap-6 p-4 md:p-6">{children}</div>
}
