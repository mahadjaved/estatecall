# Deployment notes

For the tested migration order and single-agency rollout, follow [Agency deployment and handover](agency-deployment.md). These notes describe earlier feature migrations.

## 1. Run new migration

Apply this in the Supabase SQL editor (idempotent — safe to re-run).

**Prerequisite for a brand-new Supabase project:** every file under
`supabase/migrations/` assumes the base schema in `supabase/schema.sql` has
already been applied (it's what creates `public.businesses` and every other
core table). If you see
`ERROR: 42P01: relation "public.businesses" does not exist` while running
any migration, run `supabase/schema.sql` first, then re-run the migration.
An existing/already-running deployment already has this applied and can
skip straight to the table below.

| File | Enables |
| --- | --- |
| `supabase/migrations/add_chat_media_bucket.sql` | Media attachments in the WhatsApp inbox |
| `supabase/migrations/add_contact_tags.sql` | Contact tagging in the CRM |
| `supabase/migrations/add_default_currency.sql` | Settings → Deals & currency (`businesses.default_currency`) |
| `supabase/migrations/add_avatars_bucket.sql` | Settings → Your profile avatar upload (`avatars` storage bucket) |
| `supabase/migrations/add_whatsapp_appointment_drafts.sql` | WhatsApp appointment confirmation state and YES/NO handling |
| `supabase/migrations/repair_whatsapp_appointment_drafts.sql` | Run after the draft-table migration, even if it was already applied: repairs atomic upsert prerequisites and server privileges |
| `supabase/migrations/white_label_cleanup.sql` | Adds `brand_name` to businesses, drops unused `subscriptions` table |
| `supabase/migrations/add_dashboard_dock_mode.sql` | Settings → Experimental Bottom dock preference (`user_dashboard_preferences.dock_mode`) |

**Until `white_label_cleanup.sql` runs**, Settings → Branding will fail
with a "column does not exist" error. The sidebar brand name will fall back
to the business name.

**Until `add_chat_media_bucket.sql` runs**, the paperclip menu will upload and
then fail with a clear "chat-media storage bucket is missing" message. Text
messaging is unaffected.

**Until `add_default_currency.sql` runs**, `GET /api/account/currency` and
`PATCH /api/account/currency` (Settings → Deals & currency) will fail with a
"column does not exist" error from Postgres.

**Until `add_avatars_bucket.sql` runs**, avatar uploads in Settings → Your
profile fail with a clear Storage error; name/email editing is unaffected.

### WhatsApp draft repair rollout

Run `repair_whatsapp_appointment_drafts.sql` in the **same Supabase project used
by the deployed app**, then deploy the code. This is a separate forward migration;
having run an older copy of `add_whatsapp_appointment_drafts.sql` is not sufficient.
The repair keeps only the newest pending draft per business/contact, leaves booked
appointments untouched, grants server-only table access, and refreshes the API schema
cache. It is transactional and safe to rerun. It briefly locks the draft table.

Test a new WhatsApp booking: confirmation buttons should appear, YES should create
one appointment, and NO on a separate new draft should cancel it. Check the widget
still books normally. If preparation still fails, capture the server log beginning
`[whatsapp] storeDraft insert error:`. `42P10` means the conflict key is missing;
`42501` means insufficient permissions; other codes must be investigated rather
than assuming the migration is the cause. Do not paste customer data or keys.

Local database regression checks: `npm run test:whatsapp-drafts`. These use an
isolated PostgreSQL runtime, not production credentials or a live WhatsApp account.

## 2. Invite links

Invite URLs resolve their origin from, in order:

1. `NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_SITE_URL`
2. `X-Forwarded-Host` (set by Vercel, nginx, Cloudflare)
3. The raw `Host` header

Setting `NEXT_PUBLIC_APP_URL` explicitly is the reliable option.

## 3. Removed routes

- `/admin/billing` — deleted along with the Billing & Plan settings section.
- `/signup` — self-service registration removed. New users sign up inline
  on invite pages (`/join/[token]`).
- `/properties`, `/book` — static portal pages removed.

## 4. White-label model

This product is now a white-label, one-time-fee SaaS. Each deployment
serves a single business. Key changes:

- **No self-service signup.** The first admin account is provisioned via
  Supabase or a seed script. Additional users are added via team invites.
- **No subscriptions/billing.** The `subscriptions` table and all Stripe
  dependencies have been removed.
- **Brand name.** Configure via Settings → Branding. Appears in the
  sidebar, login page, emails, and widgets.
