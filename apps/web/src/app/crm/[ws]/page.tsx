import { Overview } from "@/components/overview/overview"

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  return <Overview ws={ws} />
}
