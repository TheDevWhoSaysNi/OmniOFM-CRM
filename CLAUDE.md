# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Working rules

- Keep plans and solutions simple when adding functions or fixing issues.
- Scope is fixed by `docs/PRODUCT_BOUNDARIES.md` (CRM vs the separate OmniOFM Chatbot product, plus Ryan's pilot decisions). Build only what it lists; ask before adding anything extra. Where a pilot-decision section disagrees with older notes, the pilot section wins.
- Other docs: `docs/BACKEND_PLAN.md` (stack and phases), `docs/TODO.md`, `docs/DELIVERY.md`.

## Commands

Root `run.sh` manages both apps (pids/logs in `.run/`):

```
./run.sh setup            # npm install, go mod download, create .env files from .env.example
./run.sh start [api|web]  # (re)start and tail logs; also `restart`, `stop`, `status`, `logs`
./run.sh test             # go test ./... in apps/api
```

- API (`apps/api`, Go, port 4001): `go run .`, `go test ./...`, single test: `go test -run TestName ./...`
- Web (`apps/web`, Next.js 15 / React 19, port 4100): `npm run dev`, `npm run build`, `npm run lint` (no JS test runner)

Config: `apps/api/.env` and `apps/web/.env.local` (copy from `.env.example`). The API refuses to start without `DATABASE_URL`.

## Architecture

Two apps, no shared packages:

- **`apps/web`**: Next.js App Router. Routes live under `src/app/crm/[ws]/...` (one page per feature: inbox, vault, campaigns, team, analytics, etc.) plus `(auth)` and `invites/[token]`. `next.config.ts` rewrites `/api/*` to the Go API, so the browser always calls same-origin `/api/crm/...` (`src/lib/api.ts`) and the session is an httpOnly cookie. Uploads through the proxy are allowed up to 1.6 GB (vault). UI is shadcn/radix in `components/ui`. Firebase web SDK is used only for sign-in; `lib/mock.ts` and `demo-overview.tsx` are leftover mock data.
- **`apps/api`**: single Go `package main` split by file (no sub-packages), `chi` router, `pgx/v5` Postgres. `main.go` holds `Config`, the `Server` struct and the full route table in `routes()`.
  - Route layering: public auth routes (strict rate limit) → `requireUser` session → `/w/{ws}` with `requireMember` → `requireRole("management" | "admin")`. Roles rank member < management < admin < owner (mirrored in `web/src/lib/api.ts`). Everything is workspace-scoped by slug.
  - Webhooks (`/webhooks/fanvue`, `/webhooks/shkeeper`) and OAuth callbacks (`/oauth/...`) sit outside the Origin/CSRF check and verify requests themselves.
  - DB: SQL migrations in `migrations/` are embedded and applied automatically on startup in name order, tracked in `crm_migrations`; all tables are `crm_`-prefixed. Add a new numbered file rather than editing old ones (note 019 is absent).
  - The DB is remote (~200 ms per query), so `cache.go` provides in-memory TTL caches (sessions, membership, settings, media links) that must be invalidated on logout/role change/removal. The pgx pool uses `QueryExecModeExec` for Neon's pooler.
  - Background goroutines started in `main`: `syncLoop` (creator/conversation sync), `resumeLoop` (bot pause timers), `autoTagLoop`, `campaignLoop` (scheduled mass messages). Live UI updates go through an SSE hub at `/w/{ws}/stream`.
  - External integrations: Fanvue (OAuth + webhook, `fanvue*.go`, `vault_fanvue.go`), the separate OmniOFM Chatbot via service token (`botsync.go`, `connections.go`), an entitlement/credits service (`payments.go`), Cloudflare R2 for vault media (`media.go`, `vault.go`), a QC bridge for tip-credit overrides (`tipoverrides.go`), self-hosted LibreTranslate (`translate.go`, intentionally no Google/DeepL because chats can be adult), SMTP for password reset (`reset.go`). Connection credentials are AES-GCM encrypted (`crypto.go`). Auth is Firebase ID token verification plus email/password (`auth.go`); Firebase is optional at boot.
  - `CRM_ADMIN_ONLY=true` restricts workspace access to owners/admins (pilot setting).
- **Inbox**: the most active area (`web/src/components/inbox/live-inbox.tsx` ↔ `apps/api/inbox*.go`, `fans.go`, `gifs.go`); `inbox-cache.ts` caches client-side.
