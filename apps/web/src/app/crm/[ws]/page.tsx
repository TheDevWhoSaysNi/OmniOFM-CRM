import { Overview } from "@/components/overview/overview"
import { MemberRedirect } from "@/components/member-redirect"

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  return <MemberRedirect ws={ws}><Overview ws={ws} /></MemberRedirect>
}
