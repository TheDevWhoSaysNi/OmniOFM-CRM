"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { FileText, Loader2, Lock, Pencil, Search, Trash2, Upload } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { FanvueLibrary } from "@/components/vault/fanvue-library"
import { PageBody, PageHeader } from "@/components/page-header"
import { MemberRedirect } from "@/components/member-redirect"
import { useWorkspace } from "@/components/workspace-provider"
import { api, roleRank } from "@/lib/api"

type Asset = {
  id: string; creatorId: string | null; creatorName: string; title: string; mediaType: "image" | "video" | "audio" | "document"; onFanvue?: boolean; fanvueIds?: string[]
  sizeBytes: number; priceCents: number; tags: string[]; url: string; createdAt: string
  sends?: number; unlocks?: number; revenueCents?: number; suggestedCents?: number
}
type Creator = { id: string; displayName: string; platform?: string }

const USAGE = [["all", "Any use"], ["subscribers", "Subscribers"], ["followers", "Followers"], ["ppv", "PPV"], ["mass_messages", "Mass messages"]]

const gradients = ["from-[#dccbc1] to-[#cdb4a8]", "from-[#c8d0da] to-[#b3bfcc]", "from-[#cdd7c8] to-[#b8c6b1]", "from-[#d9c8d0] to-[#c7b0bb]", "from-[#e2d8c5] to-[#d1c3a9]", "from-[#c6d5d7] to-[#adc2c5]"]

const toCents = (s: string) => Math.max(0, Math.round((Number(s) || 0) * 100))
const parseTags = (s: string) => s.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 10)

function UploadDialog({ slug, creators, onDone }: { slug: string; creators: Creator[]; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState("")
  const [price, setPrice] = useState("")
  const [picked, setCreatorId] = useState("")
  const creatorId = picked || (creators.length === 1 ? creators[0].id : "")
  const [tags, setTags] = useState("")
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!file || !creatorId) return
    setBusy(true)
    const fd = new FormData()
    fd.append("file", file)
    fd.append("title", title)
    fd.append("priceCents", String(toCents(price)))
    fd.append("creatorId", creatorId)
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
            <DialogHeader><DialogTitle>Upload media</DialogTitle><DialogDescription>JPG, PNG, WEBP, GIF, MP4, MOV, WEBM or audio (MP3, M4A, WAV, OGG) or PDF, up to 1.5 GB (PDF 100 MB). Large videos are compressed automatically.</DialogDescription></DialogHeader>
            <Input type="file" required accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm,audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/ogg,application/pdf"
              onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, "")) }} />
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2"><Label>Title</Label><Input maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
              <div className="grid gap-2"><Label>Price ($)</Label><Input type="number" min={0} step="0.01" placeholder="0" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
            </div>
            <div className="grid gap-2"><Label>Creator</Label>
              <Select value={creatorId} onValueChange={setCreatorId}><SelectTrigger className="w-full"><SelectValue placeholder="Choose a creator" /></SelectTrigger>
                <SelectContent>{creators.map((c) => <SelectItem key={c.id} value={c.id}>{c.displayName}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="grid gap-2"><Label>Tags</Label><Input placeholder="beach, tier-2" value={tags} onChange={(e) => setTags(e.target.value)} /></div>
            <DialogFooter><Button type="submit" disabled={busy || !file || !creatorId}>{busy ? <><Loader2 className="animate-spin" /> Uploading…</> : "Upload"}</Button></DialogFooter>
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
          <div className="grid gap-2">
            <Label>Price ($)</Label>
            <Input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
            {!!asset.suggestedCents && asset.suggestedCents !== toCents(price) && (
              <button type="button" className="w-fit text-xs text-muted-foreground underline" onClick={() => setPrice(String(asset.suggestedCents! / 100))}>
                Suggested ${(asset.suggestedCents / 100).toFixed(0)} · based on what {asset.unlocks ? "this item" : "similar items"} sold for
              </button>
            )}
          </div>
          <div className="grid gap-2"><Label>Tags</Label><Input value={tags} onChange={(e) => setTags(e.target.value)} /></div>
        </div>
        <DialogFooter><Button onClick={save} disabled={!title.trim()}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function VaultPage() {
  const { workspace } = useWorkspace()
  return <MemberRedirect ws={workspace.slug}><VaultInner /></MemberRedirect>
}

function VaultInner() {
  const { workspace } = useWorkspace()
  const base = `/w/${workspace.slug}`
  const canManage = roleRank[workspace.role] >= roleRank.management
  const [assets, setAssets] = useState<Asset[]>([])
  const [creators, setCreators] = useState<Creator[]>([])
  const [storage, setStorage] = useState(true)
  const [loading, setLoading] = useState(true)
  const [type, setType] = useState("all")
  const [creator, setCreator] = useState("all")
  const [q, setQ] = useState("")
  const [usage, setUsage] = useState("all")
  const [folder, setFolder] = useState("all")
  const [folders, setFolders] = useState<string[]>([])
  const [query, setQuery] = useState("")
  const [editing, setEditing] = useState<Asset | null>(null)
  const [deleting, setDeleting] = useState<Asset | null>(null)

  const load = useCallback(() => {
    api<{ assets: Asset[]; storageConfigured: boolean }>(`${base}/vault`)
      .then((d) => { setAssets(d.assets); setStorage(d.storageConfigured) })
      .catch((e) => toast.error(e.message))
      .finally(() => setLoading(false))
    api<{ creators: Creator[] }>(`${base}/creators`).then((d) => setCreators(d.creators)).catch(() => {})
  }, [base])
  useEffect(load, [load])

  const shown = useMemo(() => assets.filter((a) =>
    (type === "all" || a.mediaType === type) &&
    (creator === "all" || a.creatorId === creator || a.creatorId === null) &&
    (!q || a.title.toLowerCase().includes(q.toLowerCase()) || a.tags.some((t) => t.toLowerCase().includes(q.toLowerCase())))), [assets, type, creator, q])

  // With one creator picked (managers), their live Fanvue vault is shown under the CRM uploads.
  const showFanvue = canManage
  const fanvueCreators = creators.filter((c) => (creator === "all" || c.id === creator) && (!c.platform || c.platform === "fanvue"))
  const fanvueOnly = usage !== "all" || folder !== "all" // usage/folder only exist on Fanvue
  const hideIds = useMemo(() => new Set(assets.flatMap((a) => a.fanvueIds ?? [])), [assets])
  useEffect(() => { const t = setTimeout(() => setQuery(q), 350); return () => clearTimeout(t) }, [q])
  useEffect(() => {
    setUsage("all"); setFolder("all"); setFolders([])
    if (showFanvue && creator !== "all") api<{ folders: string[] }>(`${base}/vault/fanvue/folders?creatorId=${creator}`).then((d) => setFolders(d.folders)).catch(() => {})
  }, [showFanvue, creator, base])

  // Chatters may preview but not save: block context menu and native download controls.
  const noSave = !canManage ? { onContextMenu: (e: React.MouseEvent) => e.preventDefault(), draggable: false } : {}

  return (
    <>
      <PageHeader title="Vault" description="Media chatters can attach in chats">
        {canManage && storage && <UploadDialog slug={workspace.slug} creators={creators} onDone={load} />}
      </PageHeader>
      <PageBody>
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={type} onValueChange={setType} className="w-full overflow-x-auto sm:w-auto"><TabsList><TabsTrigger value="all">All</TabsTrigger><TabsTrigger value="image">Photos</TabsTrigger><TabsTrigger value="video">Videos</TabsTrigger><TabsTrigger value="audio">Audio</TabsTrigger><TabsTrigger value="document">PDF</TabsTrigger></TabsList></Tabs>
          {(
            <Select value={creator} onValueChange={setCreator}>
              <SelectTrigger className="min-w-0 flex-1 sm:w-44 sm:flex-none"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">All creators</SelectItem>{creators.map((c) => <SelectItem key={c.id} value={c.id}>{c.displayName}</SelectItem>)}</SelectContent>
            </Select>
          )}
          {showFanvue && (
            <>
              <Select value={usage} onValueChange={setUsage}>
                <SelectTrigger className="min-w-0 flex-1 sm:w-36 sm:flex-none"><SelectValue /></SelectTrigger>
                <SelectContent>{USAGE.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
              </Select>
              {creator !== "all" && (
                <Select value={folder} onValueChange={setFolder}>
                  <SelectTrigger className="min-w-0 flex-1 sm:w-36 sm:flex-none"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="all">All folders</SelectItem>{folders.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}</SelectContent>
                </Select>
              )}
            </>
          )}
          <div className="relative w-full sm:ml-auto sm:w-64">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input placeholder="Search by tag or title" className="w-full pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {!storage && <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">Media storage (Cloudflare R2) isn&apos;t configured on the server, so uploads are disabled.</div>}
        <div className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground sm:items-center sm:px-4 sm:py-3 sm:text-sm">
          <Lock className="mt-0.5 size-4 shrink-0 sm:mt-0" /> Chatters can preview media but can&apos;t download raw files. Preview links expire after 5 minutes.
        </div>
        {fanvueOnly ? null : loading ? (
          <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />
        ) : shown.length === 0 ? (
          showFanvue && fanvueCreators.length > 0 ? null : <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{assets.length ? "Nothing matches your filters." : "No media yet."}</p>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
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
                  {v.mediaType === "document" && <FileText className="size-10 text-muted-foreground" />}
                  {v.url && v.mediaType === "audio" && (
                    <audio src={v.url} className="w-[90%]" controls preload="metadata"
                      controlsList={canManage ? undefined : "nodownload noplaybackrate"} />
                  )}
                  <Badge variant="secondary" className="absolute top-2 left-2">{v.mediaType === "video" ? "Video" : v.mediaType === "audio" ? "Audio" : v.mediaType === "document" ? "PDF" : "Photo"}</Badge>
                  {(v.creatorId || v.onFanvue) && <Badge variant="outline" className="absolute bottom-2 left-2 bg-background/80">{v.onFanvue ? "On Fanvue" : "Syncing…"}</Badge>}
                  {v.priceCents > 0 && <Badge className="absolute top-2 right-2">${(v.priceCents / 100).toFixed(2)}</Badge>}
                </div>
                <div className="min-w-0 space-y-2 p-2 sm:p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-medium sm:text-base">{v.title}</span>
                    {canManage && (
                      <div className="flex shrink-0 gap-0.5">
                        <Button size="icon" variant="ghost" className="size-7" onClick={() => setEditing(v)}><Pencil /></Button>
                        <Button size="icon" variant="ghost" className="size-7"
                          onClick={() => setDeleting(v)}>
                          <Trash2 />
                        </Button>
                      </div>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">{v.creatorName || "Shared"}</div>
                  {(
                    <>
                      <div className="flex flex-wrap gap-1">
                        {v.priceCents === 0 ? <Badge variant="secondary" className="text-[10px]">Free</Badge> : null}
                        {(v.unlocks ?? 0) > 0 && <Badge className="bg-emerald-500/15 text-[10px] text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300">Bought</Badge>}
                        {(v.sends ?? 0) > 0 ? <Badge variant="secondary" className="text-[10px]">Sent</Badge> : <Badge variant="outline" className="text-[10px]">Unsent</Badge>}
                      </div>
                      <div className="font-data text-xs text-muted-foreground">
                        {v.sends ?? 0} sent · {v.unlocks ?? 0} unlocked · ${((v.revenueCents ?? 0) / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}
                        {v.priceCents === 0 && !!v.suggestedCents && <span className="ml-1 text-foreground">· suggest ${(v.suggestedCents / 100).toFixed(0)}</span>}
                      </div>
                    </>
                  )}
                  <div className="flex flex-wrap gap-1">{v.tags.map((t) => <Badge key={t} variant="outline" className="text-[10px]">{t}</Badge>)}</div>
                </div>
              </Card>
            ))}
          </div>
        )}
        {showFanvue && fanvueCreators.map((c) => <FanvueLibrary key={c.id} base={base} creatorId={c.id} label={c.displayName} type={type} usage={usage} folder={folder} query={query} hideIds={hideIds} />)}
        <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} title="Delete media?"
          description={`"${deleting?.title ?? ""}" will be deleted permanently, including its copy on Fanvue.`}
          onConfirm={async () => {
            try { await api(`${base}/vault/${deleting?.id}`, { method: "DELETE" }); toast.success("Deleted"); load() }
            catch (e) { toast.error(e instanceof Error ? e.message : "Could not delete") }
          }} />
        {editing && <EditDialog asset={editing} base={base} onClose={(changed) => { setEditing(null); if (changed) load() }} />}
      </PageBody>
    </>
  )
}
