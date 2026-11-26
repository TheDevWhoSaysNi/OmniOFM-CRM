"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { PageBody, PageHeader } from "@/components/page-header"
import { workspace } from "@/lib/mock"

export default function SettingsPage() {
  const [spendKillEnabled, setSpendKillEnabled] = useState(true)
  const [spendLimit, setSpendLimit] = useState(String(workspace.botSpendKillDollars))

  return (
    <>
      <PageHeader title="Settings" />
      <PageBody>
        <div className="mx-auto grid w-full max-w-3xl gap-6">
          <Card>
            <CardHeader><CardTitle>Workspace</CardTitle><CardDescription>Agency or solo creator mode, URL and timezone.</CardDescription></CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid gap-2"><Label>Name</Label><Input defaultValue={workspace.name} /></div>
              <div className="grid gap-2"><Label>URL slug</Label><Input defaultValue="suncoast" /></div>
              <div className="grid gap-2"><Label>Workspace mode</Label>
                <Select defaultValue={workspace.mode}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="agency">Agency managing multiple creators</SelectItem>
                    <SelectItem value="creator">Solo creator (single account)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2"><Label>Timezone</Label>
                <Select defaultValue="est"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="est">Eastern (EST)</SelectItem><SelectItem value="pst">Pacific (PST)</SelectItem><SelectItem value="utc">UTC</SelectItem></SelectContent>
                </Select>
              </div>
            </CardContent>
            <CardFooter><Button onClick={() => toast("Workspace settings saved")}>Save changes</Button></CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Chat &amp; bot-kill rules</CardTitle>
              <CardDescription>Default handoff and kill triggers sent to OmniOFM Chatbot or connected external bots.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5">
              {[
                ["Global bot automation", "Allow connected chatbot to auto-reply across active creators", true],
                ["Auto-sync new agency creators", "Automatically add new creators to both CRM and linked Chatbot", true],
                ["Kill bot when a human replies", "Immediately pause the bot when a chatter sends a message", true],
                ["Warn before re-pitching owned media", "Flag vault items a fan already bought", true],
                ["Email me on bot handoffs", "Get notified when the bot needs a human", false],
              ].map(([t, d, on]) => (
                <div key={t as string} className="flex items-center justify-between gap-4">
                  <div><div className="text-sm font-medium">{t}</div><div className="text-sm text-muted-foreground">{d}</div></div>
                  <Switch defaultChecked={on as boolean} />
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
                    <Input className="h-8 w-20" value={spendLimit} onChange={(e) => setSpendLimit(e.target.value)} disabled={!spendKillEnabled} />
                  </div>
                  <Switch checked={spendKillEnabled} onCheckedChange={setSpendKillEnabled} />
                </div>
              </div>
              <div className="grid gap-2 border-t pt-4">
                <Label>After bot is paused</Label>
                <Select defaultValue="manual"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="manual">Stay paused until a human turns it back on</SelectItem>
                    <SelectItem value="24h">Auto-resume after 24 hours of inactivity</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
            <CardFooter><Button onClick={() => toast("Bot-kill rules saved")}>Save automation rules</Button></CardFooter>
          </Card>

          <Card className="border-red-500/40">
            <CardHeader><CardTitle className="text-red-600">Danger zone</CardTitle><CardDescription>These actions can&apos;t be undone.</CardDescription></CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button variant="outline">Transfer ownership</Button>
              <Button variant="destructive">Delete workspace</Button>
            </CardContent>
          </Card>
        </div>
      </PageBody>
    </>
  )
}
