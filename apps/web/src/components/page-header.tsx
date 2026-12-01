import { Bell, Search } from "lucide-react"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Separator } from "@/components/ui/separator"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { CreditsPill } from "@/components/credits-pill"

export function PageHeader({ title, description, children }: { title: string; description?: string; children?: React.ReactNode }) {
  return (
    <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur">
      <SidebarTrigger className="-ml-0.5" />
      <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
      <h1 className="font-display text-base font-bold tracking-tight">{title}</h1>
      {description && <span className="hidden truncate text-sm text-muted-foreground md:inline">· {description}</span>}
      <div className="ml-auto flex items-center gap-1.5">
        <CreditsPill />
        {children}
        <div className="relative hidden xl:block">
          <Search className="absolute top-2 left-2.5 size-4 text-muted-foreground" />
          <Input placeholder="Search fans, creators…" className="h-8 w-52 pl-8" />
        </div>
        <Button variant="ghost" size="icon" className="relative size-8">
          <Bell />
          <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-brand" />
        </Button>
      </div>
    </header>
  )
}

export function PageBody({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col gap-4 p-3 md:p-4">{children}</div>
}
