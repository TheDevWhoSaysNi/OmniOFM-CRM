"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { api } from "@/lib/api"

type Persona = { age: string; location: string; timezone: string; personality: string; sells: string; do: string; dont: string; petNames: string }
const empty: Persona = { age: "", location: "", timezone: "", personality: "", sells: "", do: "", dont: "", petNames: "" }

// Creator persona for AI reply ideas and fan memory, opened from the creator column. Managers edit; others read.
export function PersonaDialog({ slug, creator, canEdit, onClose }: {
  slug: string; creator: { id: string; name: string } | null; canEdit: boolean; onClose: () => void
}) {
  const [p, setP] = useState<Persona>(empty)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!creator) return
    setP(empty)
    api<Persona>(`/w/${slug}/creators/${creator.id}/persona`).then((d) => setP({ ...empty, ...d })).catch(() => {})
  }, [slug, creator])

  async function save() {
    if (!creator) return
    setSaving(true)
    try {
      await api<Persona>(`/w/${slug}/creators/${creator.id}/persona`, { method: "PUT", body: p })
      toast.success("Persona saved")
      onClose()
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save") }
    finally { setSaving(false) }
  }

  const field = (k: keyof Persona, label: string, ph: string, long = false) => (
    <div className="grid gap-1.5">
      <Label className="text-xs">{label}</Label>
      {long
        ? <Textarea rows={2} placeholder={ph} value={p[k]} disabled={!canEdit} onChange={(e) => setP({ ...p, [k]: e.target.value })} />
        : <Input placeholder={ph} value={p[k]} disabled={!canEdit} onChange={(e) => setP({ ...p, [k]: e.target.value })} />}
    </div>
  )
  return (
    <Dialog open={!!creator} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>AI persona · {creator?.name}</DialogTitle>
          <DialogDescription>Who she is. AI reply ideas write as her and follow these rules; fan memory uses it so her details are not saved as the fan&apos;s.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            {field("age", "Age", "24")}
            {field("location", "Location", "Miami, Florida")}
            {field("timezone", "Timezone", "Eastern (New York)")}
          </div>
          {field("personality", "Personality", "Sweet girl-next-door, a bit shy at first, playful once she knows you", true)}
          {field("sells", "Content she makes and sells", "Lingerie and bikini photos, solo videos, custom photos. No feet, no B/G.", true)}
          {field("petNames", "Pet names and emojis", "bby, babe, handsome · 💗 ✨ 🥺 🤭")}
          <div className="grid gap-4 sm:grid-cols-2">
            {field("do", "Always", "Ask about his day. Keep messages short.", true)}
            {field("dont", "Never", "Never mention a boyfriend. Never talk about other creators.", true)}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{canEdit ? "Cancel" : "Close"}</Button>
          {canEdit && <Button onClick={save} disabled={saving}>Save persona</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
