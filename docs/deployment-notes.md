# Deployment notes

Changes that need action beyond deploying the code.

## 1. Run new migration

Apply this in the Supabase SQL editor (idempotent — safe to re-run):

| File | Enables |
| --- | --- |
| `supabase/migrations/add_chat_media_bucket.sql` | Media attachments in the WhatsApp inbox |
| `supabase/migrations/add_contact_tags.sql` | Contact tagging in the CRM |

**Until `add_chat_media_bucket.sql` runs**, the paperclip menu will upload and
then fail with a clear "chat-media storage bucket is missing" message. Text
messaging is unaffected.

## 2. Invite links

Invite URLs resolve their origin from, in order:

1. `NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_SITE_URL`
2. `X-Forwarded-Host` (set by Vercel, nginx, Cloudflare)
3. The raw `Host` header

Setting `NEXT_PUBLIC_APP_URL` explicitly is the reliable option.

## 3. Removed route

`/admin/billing` has been deleted along with the Billing & Plan settings
section. If anything external links to it, that link will now 404.
