"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Loader2, Lock, Pencil, Search, Trash2, Upload } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageBody, PageHeader } from "@/components/page-header"
import { gradients } from "@/components/inbox/inbox"
import { useWorkspace } from "@/components/workspace-provider"
import { api, roleRank } from "@/lib/api"
import { creatorById, vault as mockVault } from "@/lib/mock"

type Asset = {
  id: string; creatorId: string | null; creatorName: string; title: string; mediaType: "image" | "video"
  sizeBytes: number; priceCents: number; tags: string[]; url: string; createdAt: string
}
type Creator = { id: string; displayName: string }

const demoAssets: Asset[] = mockVault.map((v) => ({
  id: v.id, creatorId: v.creatorId, creatorName: creatorById(v.creatorId).name, title: v.title, mediaType: v.type as "image" | "video",
  sizeBytes: 0, priceCents: v.price * 100, tags: v.tags, url: "", createdAt: "",
}))

const toCents = (s: string) => Math.max(0, Math.round((Number(s) || 0) * 100))
const parseTags = (s: string) => s.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 10)

function UploadDialog({ slug, creators, onDone }: { slug: string; creators: Creator[]; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState("")
  const [price, setPrice] = useState("")
  const [creatorId, setCreatorId] = useState("none")
  const [tags, setTags] = useState("")
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!file) return
    setBusy(true)
    const fd = new FormData()
    fd.append("file", file)
    fd.append("title", title)
    fd.append("priceCents", String(toCents(price)))
    if (creatorId !== "none") fd.append("creatorId", creatorId)
    fd.append("tags", tags)
    try {
      const res = await fetch(`/api/crm/w/${slug}/vault`, { method: "POST", body: fd, credentials: "same-origin" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Upload failed")
      toast.success("Uploaded")
      setOpen(false)
      setFile(null)
      setTitle("")
      setPrice("")
      setTags("")
      onDone()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed")
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button size="sm" className="h-8" onClick={() => setOpen(true)}><Upload /> Upload</Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent>
          <form onSubmit={submit} className="grid gap-4">
            <DialogHeader><DialogTitle>Upload media</DialogTitle><DialogDescription>JPG, PNG, WEBP, GIF, MP4, MOV or WEBM, up to 500 MB.</DialogDescription></DialogHeader>
            <Input type="file" required accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm"
              onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, "")) }} />
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2"><Label>Title</Label><Input maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
              <div className="grid gap-2"><Label>Price ($)</Label><Input type="number" min={0} step="0.01" placeholder="0" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
            </div>
            <div className="grid gap-2"><Label>Creator</Label>
              <Select value={creatorId} onValueChange={setCreatorId}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="none">Shared (all creators)</SelectItem>{creators.map((c) => <SelectItem key={c.id} value={c.id}>{c.displayName}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="grid gap-2"><Label>Tags</Label><Input placeholder="beach, tier-2" value={tags} onChange={(e) => setTags(e.target.value)} /></div>
            <DialogFooter><Button type="submit" disabled={busy || !file}>{busy ? <><Loader2 className="animate-spin" /> Uploading…</> : "Upload"}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

function EditDialog({ asset, base, onClose }: { asset: Asset; base: string; onClose: (changed: boolean) => void }) {
  const [title, setTitle] = useState(asset.title)
  const [price, setPrice] = useState(String(asset.priceCents / 100))
  const [tags, setTags] = useState(asset.tags.join(", "))

  async function save() {
    try {
      await api(`${base}/vault/${asset.id}`, { method: "PATCH", body: { title, priceCents: toCents(price), tags: parseTags(tags) } })
      toast.success("Saved")
      onClose(true)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save")
    }
  }

  return (
    <Dialog open onOpenChange={() => onClose(false)}>
      <DialogContent>
        <DialogHeader><DialogTitle>Edit media</DialogTitle></DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2"><Label>Title</Label><Input maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="grid gap-2"><Label>Price ($)</Label><Input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
          <div className="grid gap-2"><Label>Tags</Label><Input value={tags} onChange={(e) => setTags(e.target.value)} /></div>
        </div>
        <DialogFooter><Button onClick={save} disabled={!title.trim()}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function VaultPage() {
  const { workspace } = useWorkspace()
  const demo = workspace.id === "demo"
  const base = `/w/${workspace.slug}`
  const canManage = !demo && roleRank[workspace.role] >= roleRank.management
  const [assets, setAssets] = useState<Asset[]>(demo ? demoAssets : [])
  const [creators, setCreators] = useState<Creator[]>([])
  const [storage, setStorage] = useState(true)
  const [loading, setLoading] = useState(!demo)
  const [type, setType] = useState("all")
  const [creator, setCreator] = useState("all")
  const [q, setQ] = useState("")
  const [editing, setEditing] = useState<Asset | null>(null)

  const load = useCallback(() => {
    if (demo) return
    api<{ assets: Asset[]; storageConfigured: boolean }>(`${base}/vault`)
      .then((d) => { setAssets(d.assets); setStorage(d.storageConfigured) })
      .catch((e) => toast.error(e.message))
      .finally(() => setLoading(false))
    api<{ creators: Creator[] }>(`${base}/creators`).then((d) => setCreators(d.creators)).catch(() => {})
  }, [demo, base])
  useEffect(load, [load])

  const shown = useMemo(() => assets.filter((a) =>
    (type === "all" || a.mediaType === type) &&
    (creator === "all" || a.creatorId === creator) &&
    (!q || a.title.toLowerCase().includes(q.toLowerCase()) || a.tags.some((t) => t.toLowerCase().includes(q.toLowerCase())))), [assets, type, creator, q])

  // Chatters may preview but not save: block context menu and native download controls.
  const noSave = !canManage ? { onContextMenu: (e: React.MouseEvent) => e.preventDefault(), draggable: false } : {}

  return (
    <>
      <PageHeader title="Vault" description="Media chatters can attach in chats">
        {canManage && storage && <UploadDialog slug={workspace.slug} creators={creators} onDone={load} />}
      </PageHeader>
      <PageBody>
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={type} onValueChange={setType}><TabsList><TabsTrigger value="all">All</TabsTrigger><TabsTrigger value="image">Photos</TabsTrigger><TabsTrigger value="video">Videos</TabsTrigger></TabsList></Tabs>
          {!demo && (
            <Select value={creator} onValueChange={setCreator}>
              <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">All creators</SelectItem>{creators.map((c) => <SelectItem key={c.id} value={c.id}>{c.displayName}</SelectItem>)}</SelectContent>
            </Select>
          )}
          <div className="relative ml-auto">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input placeholder="Search by tag or title" className="w-64 pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {!storage && <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">Media storage (Cloudflare R2) isn&apos;t configured on the server, so uploads are disabled.</div>}
        <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          <Lock className="size-4" /> Chatters can preview media but can&apos;t download raw files. Preview links expire after 5 minutes.
        </div>
        {loading ? (
          <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />
        ) : shown.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{assets.length ? "Nothing matches your filters." : "No media yet."}</p>
        ) : (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
            {shown.map((v, i) => (
              <Card key={v.id} className="group gap-0 overflow-hidden py-0">
                <div className={`relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-gradient-to-br ${gradients[i % gradients.length]}`} {...noSave}>
                  {v.url && v.mediaType === "image" && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={v.url} alt={v.title} className="size-full object-cover" {...noSave} />
                  )}
                  {v.url && v.mediaType === "video" && (
                    <video src={v.url} className="size-full object-cover" controls preload="metadata"
                      controlsList={canManage ? undefined : "nodownload noplaybackrate"} disablePictureInPicture={!canManage} {...noSave} />
                  )}
                  <Badge variant="secondary" className="absolute top-2 left-2">{v.mediaType === "video" ? "Video" : "Photo"}</Badge>
                  {v.priceCents > 0 && <Badge className="absolute top-2 right-2">${(v.priceCents / 100).toFixed(2)}</Badge>}
                </div>
                <div className="space-y-2 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{v.title}</span>
                    {canManage && (
                      <div className="flex shrink-0 gap-0.5">
                        <Button size="icon" variant="ghost" className="size-7" onClick={() => setEditing(v)}><Pencil /></Button>
                        <Button size="icon" variant="ghost" className="size-7"
                          onClick={() => confirm(`Delete "${v.title}" permanently?`) && api(`${base}/vault/${v.id}`, { method: "DELETE" }).then(() => { toast.success("Deleted"); load() }).catch((e) => toast.error(e.message))}>
                          <Trash2 />
                        </Button>
                      </div>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">{v.creatorName || "Shared"}</div>
                  <div className="flex flex-wrap gap-1">{v.tags.map((t) => <Badge key={t} variant="outline" className="text-[10px]">{t}</Badge>)}</div>
                </div>
              </Card>
            ))}
          </div>
        )}
        {editing && <EditDialog asset={editing} base={base} onClose={(changed) => { setEditing(null); if (changed) load() }} />}
      </PageBody>
    </>
  )
}
