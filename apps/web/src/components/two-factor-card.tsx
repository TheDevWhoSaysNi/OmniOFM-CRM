"use client"

import { useEffect, useState } from "react"
import { QRCodeSVG } from "qrcode.react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { api, ApiError } from "@/lib/api"

// Two-factor sign-in with an authenticator app (Google Authenticator, 1Password, Authy).
export function TwoFactorCard() {
  const [on, setOn] = useState<boolean | null>(null)
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null)
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api<{ twoFactor: boolean }>("/me").then((d) => setOn(d.twoFactor)).catch(() => setOn(false))
  }, [])

  async function call(path: string, body?: unknown) {
    setBusy(true)
    try {
      return await api<{ secret?: string; uri?: string }>(path, { method: "POST", body })
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Something went wrong")
    } finally {
      setBusy(false)
    }
  }

  async function start() {
    const d = await call("/me/2fa/setup")
    if (d?.secret && d.uri) setSetup({ secret: d.secret, uri: d.uri })
  }
  async function confirm() {
    if (await call("/me/2fa/enable", { code })) {
      setOn(true); setSetup(null); setCode("")
      toast.success("Two-factor sign-in is on")
    }
  }
  async function turnOff() {
    if (await call("/me/2fa/disable", { code })) {
      setOn(false); setCode("")
      toast.success("Two-factor sign-in is off")
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Two-factor sign-in</CardTitle>
        <CardDescription>Ask for a 6-digit code from your authenticator app when you log in. Recommended for owners and admins.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {on === null && <p className="text-sm text-muted-foreground">Loading…</p>}
        {on === false && !setup && <div><Button onClick={start} disabled={busy}>Set up two-factor</Button></div>}
        {on === false && setup && (
          <div className="grid max-w-md gap-3 text-sm">
            <p>1. In your authenticator app (Google Authenticator, 1Password, Authy), scan this QR code:</p>
            <div className="w-fit rounded-lg border bg-white p-3"><QRCodeSVG value={setup.uri} size={168} /></div>
            <p className="text-muted-foreground">Can&apos;t scan? Enter this key instead:</p>
            <code className="select-all break-all rounded-md bg-muted px-3 py-2 font-data">{setup.secret}</code>
            <p>2. Enter the 6-digit code the app shows:</p>
            <div className="flex gap-2">
              <Input inputMode="numeric" autoComplete="one-time-code" placeholder="123456" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} />
              <Button onClick={confirm} disabled={busy || code.trim().length < 6}>Turn on</Button>
            </div>
          </div>
        )}
        {on && (
          <div className="grid max-w-md gap-2 text-sm">
            <p className="text-emerald-600">Two-factor sign-in is on.</p>
            <div className="flex gap-2">
              <Input inputMode="numeric" autoComplete="one-time-code" placeholder="Code to turn it off" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} />
              <Button variant="outline" onClick={turnOff} disabled={busy || code.trim().length < 6}>Turn off</Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
