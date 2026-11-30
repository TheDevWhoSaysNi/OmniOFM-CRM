"use client"

import { useState } from "react"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

// Confirm a destructive action. Shows a spinner and locks the dialog until onConfirm finishes.
export function ConfirmDialog({ open, title, description, confirmLabel = "Delete", onConfirm, onClose }: {
  open: boolean; title: string; description: string; confirmLabel?: string
  onConfirm: () => Promise<void>; onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true)
    try { await onConfirm() } finally { setBusy(false); onClose() }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) onClose() }}>
      <DialogContent showCloseButton={false}>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={busy} onClick={run}>
            {busy ? <><Loader2 className="animate-spin" /> Deleting…</> : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
