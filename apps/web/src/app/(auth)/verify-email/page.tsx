"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { api } from "@/lib/api"

// Opened from the link in the verification email.
export default function VerifyEmailPage() {
  const [state, setState] = useState<"working" | "ok" | "bad">("working")
  const [error, setError] = useState("")

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token") ?? ""
    api("/auth/verify", { method: "POST", body: { token } })
      .then(() => setState("ok"))
      .catch((e) => { setError(e instanceof Error ? e.message : "Could not verify."); setState("bad") })
  }, [])

  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-3xl font-bold tracking-tight">Verify your email</h1>
      {state === "working" && <Loader2 className="size-5 animate-spin text-muted-foreground" />}
      {state === "ok" && (
        <>
          <p className="text-sm text-muted-foreground">Your email is verified. You can now accept your invitation or log in.</p>
          <Button asChild><Link href="/login">Log in</Link></Button>
        </>
      )}
      {state === "bad" && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
