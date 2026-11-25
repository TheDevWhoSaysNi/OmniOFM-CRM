import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { PageBody, PageHeader } from "@/components/page-header"

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" />
      <PageBody>
        <div className="mx-auto grid w-full max-w-3xl gap-6">
          <Card>
            <CardHeader><CardTitle>Workspace</CardTitle><CardDescription>Name and URL for your workspace.</CardDescription></CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid gap-2"><Label>Name</Label><Input defaultValue="Suncoast Agency" /></div>
              <div className="grid gap-2"><Label>URL slug</Label><Input defaultValue="suncoast" /></div>
              <div className="grid gap-2"><Label>Timezone</Label>
                <Select defaultValue="est"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="est">Eastern (EST)</SelectItem><SelectItem value="pst">Pacific (PST)</SelectItem><SelectItem value="utc">UTC</SelectItem></SelectContent>
                </Select>
              </div>
            </CardContent>
            <CardFooter><Button>Save changes</Button></CardFooter>
          </Card>
          <Card>
            <CardHeader><CardTitle>Chat & automation</CardTitle></CardHeader>
            <CardContent className="grid gap-5">
              {[
                ["Global bot automation", "Turn OmniOFM Chatbot on for all creators", true],
                ["Hand off to human on manual reply", "Pause the bot when a chatter replies", true],
                ["Warn before re-pitching owned media", "Flag vault items a fan already bought", true],
                ["Email me on bot handoffs", "Get notified when the bot needs a human", false],
              ].map(([t, d, on]) => (
                <div key={t as string} className="flex items-center justify-between gap-4">
                  <div><div className="text-sm font-medium">{t}</div><div className="text-sm text-muted-foreground">{d}</div></div>
                  <Switch defaultChecked={on as boolean} />
                </div>
              ))}
            </CardContent>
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
