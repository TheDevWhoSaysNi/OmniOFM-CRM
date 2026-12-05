"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { PageBody, PageHeader } from "@/components/page-header"
import { TwoFactorCard } from "@/components/two-factor-card"
import { ThemePicker } from "@/components/theme-toggle"
import { MemberRedirect } from "@/components/member-redirect"
import { useWorkspace } from "@/components/workspace-provider"
import { api, roleRank } from "@/lib/api"

type Rules = {
  botEnabled: boolean; autoSyncCreators: boolean; killOnHumanReply: boolean; warnOwnedMedia: boolean; emailHandoffs: boolean
  aiEnabled: boolean; spendKillEnabled: boolean; spendKillDollars: number; afterPause: "manual" | "24h"
}
const defaultRules: Rules = {
  botEnabled: true, autoSyncCreators: true, killOnHumanReply: true, warnOwnedMedia: true, emailHandoffs: false,
  aiEnabled: false, spendKillEnabled: true, spendKillDollars: 500, afterPause: "manual",
}
type ToggleKey = "botEnabled" | "autoSyncCreators" | "killOnHumanReply" | "warnOwnedMedia" | "emailHandoffs" | "aiEnabled"

const timezones = [
  ["America/New_York", "Eastern (New York)"], ["America/Chicago", "Central (Chicago)"], ["America/Denver", "Mountain (Denver)"],
  ["America/Los_Angeles", "Pacific (Los Angeles)"], ["Europe/London", "London"], ["Europe/Berlin", "Berlin"],
  ["Asia/Dubai", "Dubai"], ["Asia/Karachi", "Karachi"], ["Australia/Sydney", "Sydney"], ["UTC", "UTC"],
]

export default function SettingsPage() {
  const { workspace } = useWorkspace()
  return <MemberRedirect ws={workspace.slug}><SettingsInner /></MemberRedirect>
}

function SettingsInner() {
  const router = useRouter()
  const { workspace, reload } = useWorkspace()
  const isAdmin = roleRank[workspace.role] >= roleRank.admin
  const isOwner = workspace.role === "owner"
  const [name, setName] = useState(workspace.name)
  const [kind, setKind] = useState<string>(workspace.kind)
  const [timezone, setTimezone] = useState(workspace.timezone)
  const [saving, setSaving] = useState(false)
  const [admins, setAdmins] = useState<{ userId: string; email: string; name: string }[]>([])
  const [rules, setRules] = useState<Rules>(defaultRules)
  const [spendLimit, setSpendLimit] = useState(String(defaultRules.spendKillDollars))
  const [savingRules, setSavingRules] = useState(false)

  useEffect(() => {
    api<Rules>(`/w/${workspace.slug}/settings`).then((r) => { setRules(r); setSpendLimit(String(r.spendKillDollars)) }).catch(() => {})
  }, [workspace.slug])

  async function saveRules() {
    const dollars = parseInt(spendLimit, 10)
    if (!(dollars >= 1)) return toast.error("Spend threshold must be at least $1")
    setSavingRules(true)
    try {
      const res = await api<{ warning?: string }>(`/w/${workspace.slug}/settings`, { method: "PUT", body: { ...rules, spendKillDollars: dollars } })
      if (res.warning) toast.warning(res.warning)
      else toast.success("Bot-kill rules saved")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save")
    } finally {
      setSavingRules(false)
    }
  }

  useEffect(() => {
    if (!isOwner) return
    api<{ members: { userId: string; email: string; name: string; role: string }[] }>(`/w/${workspace.slug}/members`)
      .then((d) => setAdmins(d.members.filter((m) => m.role === "admin")))
      .catch(() => {})
  }, [isOwner, workspace.slug])

  async function save() {
    setSaving(true)
    try {
      await api(`/w/${workspace.slug}`, { method: "PATCH", body: { name, kind, timezone } })
      toast.success("Workspace settings saved")
      reload()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save")
    } finally {
      setSaving(false)
    }
  }

  async function transfer() {
    if (!admins.length) return toast.error("Promote someone to Admin on the Team page first.")
    const list = admins.map((a, i) => `${i + 1}. ${a.name || a.email} (${a.email})`).join("\n")
    const pick = prompt(`Transfer ownership to which admin? You will become an admin.\n${list}\n\nEnter number:`)
    const target = admins[Number(pick) - 1]
    if (!target) return
    try {
      await api(`/w/${workspace.slug}/transfer`, { method: "POST", body: { userId: target.userId } })
      toast.success(`${target.email} is now the owner`)
      reload()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not transfer")
    }
  }

  async function remove() {
    const confirmText = prompt(`This permanently deletes ${workspace.name} and all its data.\nType "${workspace.slug}" to confirm:`)
    if (confirmText !== workspace.slug) return
    try {
      await api(`/w/${workspace.slug}`, { method: "DELETE", body: { confirm: confirmText } })
      router.push("/crm/new")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete")
    }
  }

  return (
    <>
      <PageHeader title="Settings" />
      <PageBody>
        <div className="mx-auto grid w-full max-w-3xl gap-6">
          <Card>
            <CardHeader><CardTitle>Appearance</CardTitle><CardDescription>Pick a theme for this browser. System follows your device setting.</CardDescription></CardHeader>
            <CardContent><ThemePicker /></CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Workspace</CardTitle><CardDescription>Agency or solo creator mode, URL and timezone.</CardDescription></CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid gap-2"><Label>Name</Label><Input value={name} maxLength={80} disabled={!isAdmin} onChange={(e) => setName(e.target.value)} /></div>
              <div className="grid gap-2"><Label>URL</Label><Input value={`crm.omniofm.com/${workspace.slug}`} disabled /></div>
              <div className="grid gap-2"><Label>Workspace mode</Label>
                <Select value={kind} onValueChange={setKind} disabled={!isAdmin}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="agency">Agency managing multiple creators</SelectItem>
                    <SelectItem value="creator">Solo creator (single account)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2"><Label>Timezone</Label>
                <Select value={timezone} onValueChange={setTimezone} disabled={!isAdmin}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{timezones.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </CardContent>
            {isAdmin && <CardFooter><Button onClick={save} disabled={saving}>Save changes</Button></CardFooter>}
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Chat &amp; bot-kill rules</CardTitle>
              <CardDescription>Default handoff and kill triggers sent to OmniOFM Chatbot or connected external bots.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5">
              {([
                ["botEnabled", "Global bot automation", "Allow connected chatbot to auto-reply across active creators"],
                ["autoSyncCreators", "Auto-sync new agency creators", "Automatically add new agency creators to the CRM"],
                ["killOnHumanReply", "Kill bot when a human replies", "Immediately pause the bot when a chatter sends a message"],
                ["warnOwnedMedia", "Warn before re-pitching owned media", "Flag vault items a fan already bought"],
                ["emailHandoffs", "Email me on bot handoffs (email not set up yet)", "Get notified when the bot needs a human"],
                ["aiEnabled", "AI features (reply ideas and fan memory)", "Sends fan chats to OpenRouter to suggest replies and keep a memory profile of each fan"],
              ] as [ToggleKey, string, string][]).map(([k, t, d]) => (
                <div key={k} className="flex items-center justify-between gap-4">
                  <div><div className="text-sm font-medium">{t}</div><div className="text-sm text-muted-foreground">{d}</div></div>
                  <Switch checked={rules[k]} disabled={!isAdmin} onCheckedChange={(v) => setRules({ ...rules, [k]: v })} />
                </div>
              ))}
              <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-4">
                <div>
                  <div className="text-sm font-medium">Kill bot after fan spend threshold</div>
                  <div className="text-sm text-muted-foreground">Pause the bot once a fan spends this amount so a human closes high-ticket upsells.</div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1">
                    <span className="text-sm text-muted-foreground">$</span>
                    <Input className="h-8 w-20" value={spendLimit} onChange={(e) => setSpendLimit(e.target.value)} disabled={!rules.spendKillEnabled || !isAdmin} />
                  </div>
                  <Switch checked={rules.spendKillEnabled} disabled={!isAdmin} onCheckedChange={(v) => setRules({ ...rules, spendKillEnabled: v })} />
                </div>
              </div>
              <div className="grid gap-2 border-t pt-4">
                <Label>After bot is paused</Label>
                <Select value={rules.afterPause} disabled={!isAdmin} onValueChange={(v) => setRules({ ...rules, afterPause: v as Rules["afterPause"] })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="manual">Stay paused until a human turns it back on</SelectItem>
                    <SelectItem value="24h">Auto-resume after 24 hours of inactivity</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
            {isAdmin && <CardFooter><Button onClick={saveRules} disabled={savingRules}>Save automation rules</Button></CardFooter>}
          </Card>

          {<TwoFactorCard />}

          {isOwner && <Card className="border-red-500/40">
            <CardHeader><CardTitle className="text-red-600">Danger zone</CardTitle><CardDescription>These actions can&apos;t be undone.</CardDescription></CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={transfer}>Transfer ownership</Button>
              <Button variant="destructive" onClick={remove}>Delete workspace</Button>
            </CardContent>
          </Card>}
        </div>
      </PageBody>
    </>
  )
}
