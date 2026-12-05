# TODO

Things to fix or finish, mostly when we deploy.

## Inbox translator (added Dec 1)

The inbox translator (per-message **Translate** button and the composer language button) is built but **does not work until a translation server exists**. Fix it when we deploy.

**Why it doesn't work yet**
- Chats are adult content, so we must **not** use Google, DeepL, MyMemory or an LLM API: they can filter or refuse the text, and they see the messages.
- Fanvue's API has **no translation endpoint** (checked `api.fanvue.com/docs`; `CHAT_TEXT_REWRITE` is only a label for Fanvue's own AI writing tool).
- The free Google endpoint we tried first blocks our server (429 "Sorry…" page), and the MyMemory fallback refuses short or same-language text (403). Both were removed.

**What to do**
1. Run **LibreTranslate** on the VPS (about 2 CPU and 4 GB RAM):
   `docker run -d --restart unless-stopped -p 5000:5000 -e LT_LOAD_ONLY=en,es,pt,fr,de,it,nl,pl,ru,tr,ar,hi,ja,ko,zh libretranslate/libretranslate`
   The first start downloads the language models.
2. Set `LIBRETRANSLATE_URL` (and `LIBRETRANSLATE_API_KEY` if the server uses one) in `apps/api/.env`. Keep the server private, not open to the internet.
3. Restart the API and test: translate a Spanish message to English, and an English draft to Spanish.
4. Check quality on real chats. If LibreTranslate is too weak, try a self-hosted open model instead. Do not switch to a hosted API without checking its adult-content policy.

**Code**
- `apps/api/translate.go`: `POST /w/{ws}/translate`, calls LibreTranslate only. Without `LIBRETRANSLATE_URL` it answers 502 "translator is not available".
- `apps/web/src/components/inbox/live-inbox.tsx`: Translate buttons, `LANGS` list, `translateText()`.
- Not tested against a real LibreTranslate server yet.

## Other inbox extras added Dec 1

Built, only type-checked and partly tested in the browser. Click through before release:
- Fan local time and country (fan panel dropdown, time in the chat header)
- Priority sort
- `{name}` nickname in scripts
- Chat tabs

## Next work (added Dec 2)

1. **Review production, then move to the VPS.** Click through every page on https://omniofm-crm-web.vercel.app with the pilot workspace. If everything works, deploy the API and web app to the VPS.
2. **Pilot settings** (code is built; each needs a value in `apps/api/.env`, then a live test):
   - `DISCORD_HANDOFF_WEBHOOK_URL`: Discord alert when the bot hands a chat to a human
   - `QC_BRIDGE_URL` and `CRM_BRIDGE_SERVICE_TOKEN`: tip credit page
   - `SMTP_*` with `SMTP_FROM=no-reply@...`: password reset, welcome, new sign-in, role change and invite emails (all skipped when SMTP is empty)
   - `LIBRETRANSLATE_URL`: translator (see above)
3. **New connections: Stacked and Telegram.** The inbox only has Fanvue today. Blocked until Ryan sends:
   - Stacked: a test account and API access
   - Telegram: a bot token from @BotFather and a test account
4. **AI / LLM in the CRM** (suggested replies, Smart Messages). Needs Ryan's and Mark's OK first, because `PRODUCT_BOUNDARIES.md` says the bot's AI lives in the Chatbot. Open questions: should it suggest replies or send them, and which model? It must be a model that accepts 18+ chat.

## Notifications (added Dec 5)

Built: in-app CRM bell + email for assignment, invite accepted, role change, inbox split, bot pause/resume and handoff, shift notes, member removed or left, ownership transfer, impersonation, connection broke, low credits and scheduled campaign done (see `BACKEND_PLAN.md`).

To do:
- Only "creator assigned" has been checked end to end. Test the rest with test accounts (they email real people and change live chats): unassign, invite accepted, role change, split, pause/resume, handoff, shift note, removal, transfer, impersonation, connection broke, low credits, campaign.
- Decide with Ryan which chat events should reach another person (reply, new message, tip, note). Skip high-volume ones.
- Replace the 20 s refresh with the live stream; add per-member mute settings.
- Exit from impersonation sends the browser to the login page instead of back to the owner.
