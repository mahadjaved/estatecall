# Deployment notes

Changes that need action beyond deploying the code.

## 1. Run two new migrations

Apply these in the Supabase SQL editor (both are idempotent — safe to re-run):

| File | Enables |
| --- | --- |
| `supabase/migrations/add_chat_media_bucket.sql` | Media attachments in the WhatsApp inbox |
| `supabase/migrations/upgrade_flows_engine.sql` | `delay` nodes, run resumption, and contact tagging in Flows |

**Until `add_chat_media_bucket.sql` runs**, the paperclip menu will upload and
then fail with a clear "chat-media storage bucket is missing" message. Text
messaging is unaffected.

**Until `upgrade_flows_engine.sql` runs**, flows work but `delay` nodes and
`set_tag` / tag-conditions will not.

## 2. Schedule the flows cron (optional but recommended)

`delay` nodes and run timeouts are processed by a sweep endpoint. Without a
scheduler, delayed flows stay parked and abandoned runs are never closed.

```
GET /api/flows/cron
```

On Vercel, add to `vercel.json`:

```json
{ "crons": [{ "path": "/api/flows/cron", "schedule": "*/5 * * * *" }] }
```

Set `CRON_SECRET` to require auth. The endpoint accepts either
`Authorization: Bearer <secret>` (what Vercel Cron sends) or `?secret=<secret>`.
If `CRON_SECRET` is unset the endpoint is open, which is fine for private
deployments.

## 3. Invite links

Invite URLs resolve their origin from, in order:

1. `NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_SITE_URL`
2. `X-Forwarded-Host` (set by Vercel, nginx, Cloudflare)
3. The raw `Host` header

Setting `NEXT_PUBLIC_APP_URL` explicitly is the reliable option.

## 4. Removed route

`/admin/billing` has been deleted along with the Billing & Plan settings
section. If anything external links to it, that link will now 404.
