"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { api } from "@/lib/api"

type Persona = { age: string; location: string; timezone: string; personality: string; sells: string; do: string; dont: string; petNames: string }
const empty: Persona = { age: "", location: "", timezone: "", personality: "", sells: "", do: "", dont: "", petNames: "" }

// Creator persona for AI reply ideas and fan memory. Managers edit; everyone can read.
export function PersonaCard({ slug, canEdit }: { slug: string; canEdit: boolean }) {
  const [creators, setCreators] = useState<{ id: string; displayName: string }[]>([])
  const [creatorId, setCreatorId] = useState("")
  const [p, setP] = useState<Persona>(empty)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api<{ creators: { id: string; displayName: string }[] }>(`/w/${slug}/creators`)
      .then((d) => { setCreators(d.creators); if (d.creators[0]) setCreatorId(d.creators[0].id) })
      .catch(() => {})
  }, [slug])
  useEffect(() => {
    if (!creatorId) return
    setP(empty)
    api<Persona>(`/w/${slug}/creators/${creatorId}/persona`).then((d) => setP({ ...empty, ...d })).catch(() => {})
  }, [slug, creatorId])

  async function save() {
    setSaving(true)
    try {
      setP({ ...empty, ...(await api<Persona>(`/w/${slug}/creators/${creatorId}/persona`, { method: "PUT", body: p })) })
      toast.success("Persona saved")
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save") }
    finally { setSaving(false) }
  }

  if (!creators.length) return null
  const field = (k: keyof Persona, label: string, ph: string, long = false) => (
    <div className="grid gap-1.5">
      <Label className="text-xs">{label}</Label>
      {long
        ? <Textarea rows={2} placeholder={ph} value={p[k]} disabled={!canEdit} onChange={(e) => setP({ ...p, [k]: e.target.value })} />
        : <Input placeholder={ph} value={p[k]} disabled={!canEdit} onChange={(e) => setP({ ...p, [k]: e.target.value })} />}
    </div>
  )
  return (
    <Card>
      <CardHeader>
        <CardTitle>Creator persona (AI)</CardTitle>
        <CardDescription>Who the creator is. AI reply ideas write as her and follow these rules; fan memory uses it so her details are not saved as the fan&apos;s.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <Select value={creatorId} onValueChange={setCreatorId}>
          <SelectTrigger className="w-full sm:w-64"><SelectValue placeholder="Pick a creator" /></SelectTrigger>
          <SelectContent>{creators.map((c) => <SelectItem key={c.id} value={c.id}>{c.displayName}</SelectItem>)}</SelectContent>
        </Select>
        <div className="grid gap-4 sm:grid-cols-3">
          {field("age", "Age", "24")}
          {field("location", "Location", "Miami, Florida")}
          {field("timezone", "Timezone", "Eastern (New York)")}
        </div>
        {field("personality", "Personality", "Sweet girl-next-door, a bit shy at first, playful and teasing once she knows you", true)}
        {field("sells", "Content she makes and sells", "Lingerie and bikini photos, solo videos, custom photos. No feet, no B/G.", true)}
        {field("petNames", "Pet names and emojis", "bby, babe, handsome · 💗 ✨ 🥺 🤭")}
        <div className="grid gap-4 sm:grid-cols-2">
          {field("do", "Always", "Ask about his day. Keep messages short. Mention the beach.", true)}
          {field("dont", "Never", "Never mention a boyfriend. Never send voice notes. Never talk about other creators.", true)}
        </div>
      </CardContent>
      {canEdit && <CardFooter><Button onClick={save} disabled={saving || !creatorId}>Save persona</Button></CardFooter>}
    </Card>
  )
}
