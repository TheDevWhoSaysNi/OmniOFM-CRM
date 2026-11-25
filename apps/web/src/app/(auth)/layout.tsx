import { Logo } from "@/components/logo"
import { LiveFeed } from "@/components/live-feed"

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="flex flex-col p-6 md:p-10">
        <Logo />
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-sm">{children}</div>
        </div>
      </div>
      <div className="landing hidden flex-col justify-center gap-10 border-l border-[var(--l-line)] p-12 lg:flex">
        <div className="max-w-md">
          <p className="font-data text-xs uppercase tracking-[0.18em] text-[var(--l-muted)]">What your team sees</p>
          <h2 className="font-display mt-4 text-4xl leading-tight font-bold tracking-tight">
            Every sale, tip and handoff, <span className="text-[var(--l-accent)]">as it happens.</span>
          </h2>
        </div>
        <div className="max-w-md"><LiveFeed /></div>
      </div>
    </div>
  )
}
