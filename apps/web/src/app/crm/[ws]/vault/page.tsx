import { Eye, Lock, Search, Upload } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageBody, PageHeader } from "@/components/page-header"
import { gradients } from "@/components/inbox/inbox"
import { creatorById, creators, vault } from "@/lib/mock"

export default function VaultPage() {
  return (
    <>
      <PageHeader title="Vault" description="Media chatters can attach in chats"><Button size="sm" className="h-8"><Upload /> Upload</Button></PageHeader>
      <PageBody>
        <div className="flex flex-wrap items-center gap-2">
          <Tabs defaultValue="all"><TabsList><TabsTrigger value="all">All</TabsTrigger><TabsTrigger value="image">Photos</TabsTrigger><TabsTrigger value="video">Videos</TabsTrigger></TabsList></Tabs>
          <Select defaultValue="all">
            <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all">All creators</SelectItem>{creators.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
          </Select>
          <div className="relative ml-auto">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input placeholder="Search by tag or set" className="w-64 pl-8" />
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          <Lock className="size-4" /> Chatters can preview and attach media but can&apos;t download raw files.
        </div>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
          {vault.map((v, i) => (
            <Card key={v.id} className="group gap-0 overflow-hidden py-0">
              <div className={`relative flex aspect-[4/3] items-center justify-center bg-gradient-to-br ${gradients[i % gradients.length]}`}>
                <Badge variant="secondary" className="absolute top-2 left-2">{v.type === "video" ? "Video" : `${v.count} photos`}</Badge>
                <Badge className="absolute top-2 right-2">${v.price}</Badge>
                <Button size="sm" variant="secondary" className="opacity-0 transition group-hover:opacity-100"><Eye /> Preview</Button>
              </div>
              <div className="space-y-2 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-medium">{v.title}</span>
                  <span className="text-xs text-money">{v.conv}% conv.</span>
                </div>
                <div className="text-xs text-muted-foreground">{creatorById(v.creatorId).name}</div>
                <div className="flex flex-wrap gap-1">{v.tags.map((t) => <Badge key={t} variant="outline" className="text-[10px]">{t}</Badge>)}</div>
              </div>
            </Card>
          ))}
        </div>
      </PageBody>
    </>
  )
}
