"use client"

import { useEffect, useRef } from "react"
import { useSidebar } from "@/components/ui/sidebar"
import { useWorkspace } from "@/components/workspace-provider"
import { LiveInbox } from "@/components/inbox/live-inbox"

export function Inbox() {
  const { workspace } = useWorkspace()
  const { setOpen } = useSidebar()
  const collapsedOnMount = useRef(false)

  useEffect(() => {
    if (!collapsedOnMount.current) {
      collapsedOnMount.current = true
      setOpen(false)
    }
  }, [setOpen])

  return <LiveInbox key={workspace.slug} />
}
