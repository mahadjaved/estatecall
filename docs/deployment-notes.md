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

## 2. Public URL and Supabase email confirmation

The app builds invite links and Supabase's `emailRedirectTo` from the domain
that actually received the request. A stale `NEXT_PUBLIC_APP_URL` value can no
longer override a live custom domain. Set the canonical value anyway because
server-rendering and integrations use it as a fallback:

```text
NEXT_PUBLIC_APP_URL=https://<your-production-domain>
```

Use only the origin: include `https://`, and do not add a path or trailing
slash. Because this is a `NEXT_PUBLIC_` value, redeploy after changing it.

Supabase also has its own redirect allow-list. It silently falls back to its
**Site URL** when `emailRedirectTo` is not allowed; a project left at the
default therefore sends an invitee to `http://localhost:3000` regardless of
application code. In **Supabase Dashboard → Authentication → URL
Configuration**, set:

```text
Site URL:       https://<your-production-domain>
Redirect URLs: https://<your-production-domain>/auth/callback**
```

The callback glob is limited to the one auth route, while allowing its
URL-encoded `next` query (used to return a verified sales agent to the exact
`/join/[token]` page). Keep `http://localhost:3000/auth/callback**` as an
additional redirect only if local signup testing is needed. Vercel preview
signup requires a separate Vercel preview wildcard; do not use a broad custom-
domain wildcard for production.

Finally, check **Authentication → Email Templates → Confirm signup**. The
confirmation button must use Supabase's generated confirmation URL:

```html
<a href="{{ .ConfirmationURL }}">Confirm email address</a>
```

A customized template that links to `{{ .SiteURL }}` ignores the
`emailRedirectTo` supplied by the app and recreates the localhost bug.

After deployment, a newly invited agent follows this complete flow:

1. account creation requests
   `https://<your-production-domain>/auth/callback?next=%2Fjoin%2F...`;
2. Supabase verifies the email and sends the PKCE code/token hash to that
   callback;
3. the callback establishes the session on the same custom domain and returns
   the agent to the invitation so it can be accepted.

## 3. Invite links

Invite URLs use `X-Forwarded-Host` (Vercel/nginx/Cloudflare), then the request's
`Host`/origin. This keeps links on the custom domain through reverse proxies.
Malformed forwarded hosts are ignored rather than emitted into a link.

## 4. Removed routes

- `/admin/billing` — deleted along with the Billing & Plan settings section.
- `/signup` — self-service registration removed. New users sign up inline
  on invite pages (`/join/[token]`).
- `/properties`, `/book` — static portal pages removed.

## 5. White-label model

This product is now a white-label, one-time-fee SaaS. Each deployment
serves a single business. Key changes:

- **No self-service signup.** The first admin account is provisioned via
  Supabase or a seed script. Additional users are added via team invites.
- **No subscriptions/billing.** The `subscriptions` table and all Stripe
  dependencies have been removed.
- **Brand name.** Configure via Settings → Branding. Appears in the
  sidebar, login page, emails, and widgets.
