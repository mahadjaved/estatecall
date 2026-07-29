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
| `supabase/migrations/white_label_cleanup.sql` | Adds `brand_name` to businesses, drops unused `subscriptions` table |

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

## 2. Invite links and Supabase Auth redirects

Invite URLs and Supabase email verification redirects now resolve from a
centralized helper (`src/lib/site-url.ts`) which defaults to
`https://estatecall-six.vercel.app` in production.

Priority order:

1. `NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_SITE_URL` (explicit, recommended)
2. `X-Forwarded-Host` / `Host` header (Vercel, nginx, Cloudflare)
3. `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL`
4. `https://estatecall-six.vercel.app` (production fallback)

**Fix for localhost verification emails:**

Previously `supabase.auth.signUp()` was called without `emailRedirectTo`,
so Supabase fell back to its dashboard Site URL (`http://localhost:3000`).
Now:

- `/join/[token]` passes `emailRedirectTo: https://<site>/auth/callback?next=/join/<token>`
- `src/app/auth/callback/route.ts` exchanges the code for a session and redirects back to the invite
- `src/app/auth/confirm/route.ts` handles legacy `token_hash` flows
- All `localhost:3000` fallbacks now point to `https://estatecall-six.vercel.app`

**Required Vercel + Supabase config:**

1. In Vercel, set `NEXT_PUBLIC_APP_URL=https://estatecall-six.vercel.app`
2. In Supabase Dashboard → Authentication → URL Configuration:
   - Site URL: `https://estatecall-six.vercel.app`
   - Additional Redirect URLs: add
     `https://estatecall-six.vercel.app/auth/callback`,
     `https://estatecall-six.vercel.app/auth/confirm`,
     `https://estatecall-six.vercel.app/join/*`,
     `https://estatecall-six.vercel.app/admin`

Setting `NEXT_PUBLIC_APP_URL` explicitly is still the most reliable option.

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
