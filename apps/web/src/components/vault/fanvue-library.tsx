"use client"
/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useState } from "react"
import { FileText, Loader2, Mic, Pencil, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api } from "@/lib/api"

type Item = { id: string; mediaType: string; name: string; caption: string; priceCents: number; status: string; thumb: string; main: string; createdAt: string }

// The creator's real Fanvue vault, live from Fanvue. Rendered under the CRM uploads in the same grid,
// driven by the vault page's filters (same filters as fanvue.com/vault). Items already uploaded from the CRM are hidden.
export function FanvueLibrary({ base, creatorId, label, type, usage, folder, query, hideIds }: {
  base: string; creatorId: string; label: string; type: string; usage: string; folder: string; query: string; hideIds: Set<string>
}) {
  const [items, setItems] = useState<Item[]>([])
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [editing, setEditing] = useState<Item | null>(null)

  const qs = useCallback((p: number) => {
    const u = new URLSearchParams({ creatorId, page: String(p) })
    if (type !== "all") u.set("mediaType", type)
    if (usage !== "all") u.set("usage", usage)
    if (folder !== "all") u.set("folder", folder)
    if (query) u.set("name", query)
    return u.toString()
  }, [creatorId, type, usage, folder, query])

  const load = useCallback((p: number) => {
    setLoading(true)
    setError("")
    api<{ items: Item[]; hasMore: boolean }>(`${base}/vault/fanvue?${qs(p)}`)
      .then((d) => { setItems((prev) => (p === 1 ? d.items : [...prev, ...d.items])); setMore(d.hasMore); setPage(p) })
      .catch((e) => { setError(e.message); if (p === 1) setItems([]) })
      .finally(() => setLoading(false))
  }, [base, qs])

  useEffect(() => { load(1) }, [load])

  const [deleting, setDeleting] = useState<Item | null>(null)
  async function remove(it: Item) {
    try {
      await api(`${base}/vault/fanvue/${it.id}?creatorId=${creatorId}`, { method: "DELETE" })
      setItems((x) => x.filter((i) => i.id !== it.id))
      toast.success("Deleted from Fanvue")
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not delete") }
  }

  const shown = items.filter((i) => !hideIds.has(i.id))

  return (
    <>
      {error && <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">{error}{!/reconnect/i.test(error) && ". If this creator was connected before the vault update, reconnect it on the Connections page."}</div>}
      {!error && !loading && shown.length === 0 && <p className="text-center text-sm text-muted-foreground">Nothing else in {label}&apos;s Fanvue vault matches.</p>}
      {shown.length > 0 && <div className="text-sm font-medium text-muted-foreground">On Fanvue · {label}</div>}
      <div className="grid grid-cols-2 gap-2 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
        {shown.map((it) => (
          <Card key={it.id} className="gap-0 overflow-hidden py-0">
            <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-muted">
              {it.mediaType === "audio" ? (it.main ? <audio src={it.main} controls preload="none" className="w-[90%]" /> : <Mic className="size-8 text-muted-foreground" />)
                : it.mediaType === "document" ? <FileText className="size-10 text-muted-foreground" />
                : it.mediaType === "video" && it.main ? <video src={it.main} poster={it.thumb || undefined} controls preload="none" className="size-full object-cover" />
                : it.thumb || it.main ? <img src={it.thumb || it.main} alt={it.name} loading="lazy" className="size-full object-cover" />
                : <span className="text-xs text-muted-foreground">{it.status === "ready" ? "No preview" : "Processing…"}</span>}
              <Badge variant="secondary" className="absolute top-2 left-2 capitalize">{it.mediaType === "document" ? "PDF" : it.mediaType}</Badge>
              {it.priceCents > 0 && <Badge className="absolute top-2 right-2">${(it.priceCents / 100).toFixed(2)}</Badge>}
            </div>
            <div className="flex min-w-0 items-center justify-between gap-2 p-2 sm:p-3">
              <span className="truncate text-sm font-medium">{it.name || "Untitled"}</span>
              <span className="flex shrink-0">
                <Button variant="ghost" size="icon" className="size-7" onClick={() => setEditing(it)}><Pencil /></Button>
                <Button variant="ghost" size="icon" className="size-7" onClick={() => setDeleting(it)}><Trash2 /></Button>
              </span>
            </div>
          </Card>
        ))}
      </div>
      {loading && <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />}
      {more && !loading && <Button variant="outline" className="mx-auto" onClick={() => load(page + 1)}>Load more</Button>}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} title="Delete from Fanvue?"
        description={`"${deleting?.name ?? ""}" will be deleted permanently from ${label}'s Fanvue vault.`}
        onConfirm={() => (deleting ? remove(deleting) : Promise.resolve())} />
      {editing && <EditFanvue item={editing} base={base} creatorId={creatorId} onClose={(changed) => { setEditing(null); if (changed) load(1) }} />}
    </>
  )
}

function EditFanvue({ item, base, creatorId, onClose }: { item: Item; base: string; creatorId: string; onClose: (changed: boolean) => void }) {
  const [name, setName] = useState(item.name)
  const [price, setPrice] = useState(String(item.priceCents / 100))
  async function save() {
    try {
      await api(`${base}/vault/fanvue/${item.id}?creatorId=${creatorId}`, { method: "PATCH", body: { name, priceCents: Math.round(Number(price || 0) * 100) } })
      toast.success("Saved on Fanvue")
      onClose(true)
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save") }
  }
  return (
    <Dialog open onOpenChange={() => onClose(false)}>
      <DialogContent>
        <DialogHeader><DialogTitle>Edit on Fanvue</DialogTitle></DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2"><Label>Name</Label><Input maxLength={255} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="grid gap-2"><Label>Recommended price ($)</Label><Input type="number" min={0} max={500} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
        </div>
        <DialogFooter><Button onClick={save} disabled={!name.trim()}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
