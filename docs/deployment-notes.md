# Deployment notes

Changes that need action beyond deploying the code.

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

**Until `add_chat_media_bucket.sql` runs**, the paperclip menu will upload and
then fail with a clear "chat-media storage bucket is missing" message. Text
messaging is unaffected.

**Until `add_default_currency.sql` runs**, `GET /api/account/currency` and
`PATCH /api/account/currency` (Settings → Deals & currency) will fail with a
"column does not exist" error from Postgres.

**Until `add_avatars_bucket.sql` runs**, avatar uploads in Settings → Your
profile fail with a clear Storage error; name/email editing is unaffected.

## 2. Invite links

Invite URLs resolve their origin from, in order:

1. `NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_SITE_URL`
2. `X-Forwarded-Host` (set by Vercel, nginx, Cloudflare)
3. The raw `Host` header

Setting `NEXT_PUBLIC_APP_URL` explicitly is the reliable option.

## 3. Removed route

`/admin/billing` has been deleted along with the Billing & Plan settings
section. If anything external links to it, that link will now 404.
