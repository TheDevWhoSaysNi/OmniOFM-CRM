# Backend Plan — make the CRM functional (Go + Firebase + Postgres)

Today: `apps/web` is a Next.js UI running on mock data (`apps/web/src/lib/mock.ts`). `apps/api` is empty.
Goal: replace every mock with a real Go API, one page at a time. Keep it simple.

## Stack

| Piece | Choice |
|-------|--------|
| API | Go 1.23, `net/http` + `chi` router, `pgx/v5` for Postgres |
| Auth | Firebase Auth on web (Google + email). Go verifies ID token with `firebase.google.com/go/v4` using the service-account JSON (`GOOGLE_APPLICATION_CREDENTIALS`, never committed). Then sets `crm_session` httpOnly cookie. |
| DB | Same existing Postgres (`DATABASE_URL`). All CRM tables prefixed **`crm_`**. Plain `.sql` files in `apps/api/migrations/`, applied in order on startup (tracked in `crm_migrations`). |
| Live updates | SSE `GET /api/crm/:ws/stream` |
| Media | Cloudflare R2 (S3 API via `aws-sdk-go-v2`). Browser uploads/views with short-lived presigned URLs; Go never streams file bytes. Keys: `crm/{workspace}/{creator}/{uuid}`. Env: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`. |

Web keeps calling `/api/...` on same origin; Next proxies to Go on `:4001` (already set in `.env.example`).

## Layout

```
apps/api/            (single Go package, split by file; split into packages only if it grows)
  main.go            config, server, routes
  middleware.go      headers, CSRF origin check, rate limit, body limit, JSON helpers
  auth.go            Firebase verify, sessions, requireUser
  notify.go          SMTP notification emails (no-op when SMTP is not set)
  notifications.go   in-app CRM notifications (bell) + the helpers that create them
  workspaces.go      /me, workspaces, requireMember, requireRole
  migrations/        001_init.sql, ... (embedded, applied on startup)
```

## Tables (all `crm_` prefixed)

1. `crm_users`, `crm_sessions`, `crm_workspaces`, `crm_workspace_members` (role: owner/admin/manager/chatter), `crm_workspace_invites`, `crm_creator_assignments`
2. `crm_service_connections` (credentials encrypted AES-GCM), `crm_synced_creators`
3. `crm_conversations`, `crm_messages`, `crm_vault_assets`, `crm_fan_purchases`
4. `crm_earnings_events`, `crm_chatter_shifts`, `crm_scripts`, `crm_campaigns`

## Phases (each = backend + swap mock for fetch on that page)

1. **Auth + workspaces** — Go scaffold, migrate, `/health`, `POST /api/crm/auth/session`, `POST /auth/logout`, `GET /me`. Wire `login`, `signup`, `crm/new`, workspace layout/sidebar.
2. **Team + invites + settings** — members CRUD, invites (`/invites/[token]`), role guard middleware.
3. **Connections** — create/test/delete connection, OmniOFM Chatbot service-token adapter first (provision/enable), sync creators.
4. **Inbox** — conversations list + filters, messages, send reply, notes/tags, fan spend panel, SSE stream.
5. **Vault** — upload to Cloudflare R2 (presigned PUT), list, attach to message as PPV; chatters preview only.
6. **Overview + analytics** — aggregate `crm_earnings_events` + shifts into KPI strip, revenue chart, chatter stats.
7. **Campaigns + scripts** — CRUD, send mass message.
8. **Billing** — read entitlement service (`ENTITLEMENT_SERVICE_URL`), show plan only.

Out of scope (per `PRODUCT_BOUNDARIES.md`): LLM auto-reply, heat scoring, per-message credit debit.

## Setup notes

- Put Firebase key outside repo; set `GOOGLE_APPLICATION_CREDENTIALS=/path/to/key.json` in `apps/api/.env`. Add `*adminsdk*.json` to `.gitignore`.
- `run.sh`: change api start to `go run .` in `apps/api`.
- Remove Express/Node `scripts/db-apply.ts` (Go migrates itself).

## Security (applies to every phase)

**Auth & sessions**
- Firebase ID token verified server-side (signature, audience, expiry, revoked check) only at `POST /auth/session`.
- Session = random 32-byte token in `crm_session` cookie: `HttpOnly`, `Secure` (prod), `SameSite=Lax`, 7-day expiry. Only the SHA-256 hash is stored in `crm_sessions`. Logout and "log out all devices" delete rows.
- Every route except `/health`, `/auth/session`, webhooks and public invite lookup goes through auth middleware.

**Access control (the big one)**
- Middleware loads the member row for `:ws` on every request; not a member → `404` (don't leak that the workspace exists).
- Role check per route (owner > admin > manager > chatter). Chatters only see conversations/vault for creators in `crm_creator_assignments`.
- Every SQL query filters by `workspace_id` from the middleware, never from the request body. IDs are UUIDs.

**CSRF & CORS**
- Web and API share one origin through the Next proxy. State-changing requests require `Origin` = `WEB_ORIGIN`, plus `SameSite` cookie. CORS allowlist only `WEB_ORIGIN`.

**Input & output**
- Decode JSON with size limit (1 MB) and `DisallowUnknownFields`; validate every field (length, enum, email, price range).
- SQL only through `pgx` parameters, no string building.
- Errors to the client are generic (`{"error":"..."}`); details only in server logs. Never log tokens, cookies, keys or message bodies.

**Secrets & data**
- Connection credentials and webhook secrets encrypted with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`); never returned by the API (show "connected" only).
- Service tokens (chatbot ↔ CRM) compared in constant time; webhooks verify HMAC signature + timestamp (reject > 5 min old).
- Invites: random token, stored hashed, single-use, expires in 7 days, must match the invited email.

**Media (R2)**
- Bucket private. Presigned URLs only after permission check, 5-minute expiry. Upload: allowlist MIME types and max size; server picks the key. Chatters get view URLs only.

**Abuse & transport**
- Rate limit per IP and per user (stricter on `/auth/*` and invite accept). Server timeouts (read/write/idle) set.
- Security headers: HSTS, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`. HTTPS only in prod.
- Audit log table `crm_audit_log` for logins, role changes, connection changes, vault deletes.

**Email notifications (SMTP)**
- One gate: `SMTP_HOST` and `SMTP_USER` must be set. If either is empty, no notification email is sent and requests behave exactly as before.
- Emails: password reset, welcome (new account), new sign-in (time, IP, method), role change / ownership transfer, removed from a workspace, invite and resend invite.
- Sent in the background, at most 5 in flight; a mail failure is logged and never blocks or fails the request. `SMTP_FROM` falls back to `SMTP_USER`.

**In-app CRM notifications (Dec 5)**
- Table `crm_notifications` (migration 029): one row per member, per workspace. `s.notify()` saves the row and also emails the member when SMTP is set. The person who made the change is never notified.
- API: `GET /w/{ws}/notifications` (latest 50 + unread count) and `POST /w/{ws}/notifications/read` (`{id}` for one, empty for all).
- UI: one bell (`notification-bell.tsx`) in the page header and in the inbox header. It refreshes every 20 s. It is separate from the inbox Messages / Notifications tab, which is for the chatbot and is untouched.
- Events that create a notification:

| Action | Who is notified |
|---|---|
| Creator assigned / unassigned (Team matrix) | The member added / removed |
| Invite accepted | The inviter |
| Role changed | The member (in-app only; the role email already exists) |
| Inbox split | Each chatter, with their chat count |
| Bot paused / resumed by a chatter | The fan's chatter, else the creator's assigned members |
| Bot hands a chat to a human | The creator's assigned members |
| Shift hand-over note added | Everyone else in the workspace (in-app only) |
| Member removed or left | Owners and admins (the removed person gets the email) |
| Ownership transferred | The new owner (in-app; the role email already exists) |
| "View as" (impersonation) started | The user being viewed (in-app + email) |
| Connection stopped syncing | Owners and admins, once a day per connection (not for shutdown or timeouts) |
| Chatbot credits under 500 | Owners and admins, once a day (checked every 30 min) |
| Scheduled campaign finished | The person who created it (in-app) |

- Not built yet: chatter replies, new fan messages, tips, instant push (SSE), per-member mute settings, tip override and settings-change alerts (ask Ryan first).

**Checks**
- Go tests for: cross-workspace access denied, chatter scoping, role guards, CSRF rejection. Run `govulncheck` + `gosec` before release.

## Requirements check (Ryan's Discord notes + GitHub issues, 2026-11-26)

| Requirement | Status in plan |
|---|---|
| Roles: owner, admin, manager, member(chatter) + extra logins | Covered (Phase 2) |
| Security / permissions | Covered (Security section) |
| Chatting UI like Infloww / CreatorHero / Fanvue | Covered (Phase 4) |
| CRM can link OmniOFM Chatbot **and other chatbots** | Covered (Phase 3 adapters) |
| Media in Cloudflare R2 | Covered (Phase 5) |
| **Workspace type: agency vs solo creator** | **Added** → `crm_workspaces.kind = agency \| creator` (Phase 1) |
| **CRM's own Fanvue OAuth** (agency login = all creators, no per-client OAuth; solo creator = own OAuth). CRM issue #1 says "CRM owns Fanvue OAuth" | **Added** → Phase 3: Fanvue OAuth (PKCE) in Go, tokens encrypted. Stacked OAuth later (redirect on crm host) |
| **New agency creators auto-added** to CRM + chatbot | **Added** → Phase 3: roster sync job (every few min + on connect) upserts `crm_synced_creators`, then tells chatbot |
| **Self-serve signup**, as automatic as possible | **Added** → Phase 1: signup → create workspace → pick agency/creator → connect Fanvue wizard, no human step |
| **Agency credits** (agency keeps balance filled) | **Changed** Phase 8: show balance + usage from entitlement, low-credit warning, link to buy. CRM never debits |
| **Human reply pauses bot** (kill switches) | **Added** → Phase 4: human send sets `automation_paused` and tells chatbot. Other kill rules (pay amount, toggle) live in chatbot |
| CRM issue #1: `POST /api/chatbot/license`, `GET /api/chatbot/credits`, enable chatbot per workspace, service token | **Added** → Phase 3 |
| Shift sessions / HQ hour sync (CRM issue #1) | In Phase 6 (`crm_chatter_shifts`); HQ sync = needs detail from Ryan |
| "Very customizable CRM" | Needs Ryan to list which settings |
| Chatbot issues #1–#7, #9, #10 (Stacked/OF/Telegram, playground, wizard, prompts, n8n) | Chatbot repo, not CRM |

## Status (2026-11-26)

All 8 phases have backend routes + integration tests (`./run.sh test`). Things that need outside setup before they work end to end:

| Item | Needed |
|---|---|
| Fanvue connect | Add `FANVUE_REDIRECT_URI` (`http://localhost:4001/oauth/fanvue/callback` locally, `https://crm.omniofm.com/oauth/fanvue/callback` prod) to the Fanvue app in Fanvue Builder |
| Fanvue live messages | Fanvue webhook → `POST /webhooks/fanvue` + `FANVUE_WEBHOOK_SECRET`. Without it, inbox syncs every 2 min + on open |
| Chatbot link | Same `CHATBOT_SERVICE_TOKEN` on CRM and chatbot (`apps/creator`), chatbot restarted |
| Invite emails | Sent automatically once `SMTP_*` is set (links are still shown in the UI). Empty SMTP = off |
| Vault media in chat | Fanvue media upload flow not wired: sending vault items returns "not supported yet" |
| Per-chat bot pause | Stored in CRM only; chatbot has no per-chat pause endpoint yet (it pauses on human replies itself) |
| CRM plan billing | Not decided (Ryan); billing page shows chatbot credits only |
