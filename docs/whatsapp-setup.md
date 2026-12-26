# WhatsApp Integration (Meta Cloud API)

The WhatsApp channel connects your EstateCall dashboard to a WhatsApp Business
number through Meta's **Cloud API**. Incoming messages appear in the WhatsApp Web
inbox in real time and the AI assistant answers them automatically.

---

## 1. Architecture

```
Customer's WhatsApp
        │
        ▼
   Meta Cloud API ──POST──▶ /api/whatsapp/webhook  ──▶ src/lib/whatsapp/inbound.ts
        ▲                                                     │
        │                                        ┌────────────┴────────────┐
        │                                        ▼                         ▼
        │                                  contacts/messages         AI agent (Gemini)
        │                                    (Supabase)          src/lib/whatsapp/agent.ts
        │                                                                  │
        └────────────── Graph API send ◀── src/lib/whatsapp/outbound.ts ◀──┘
```

| Path | Purpose |
| --- | --- |
| `src/lib/whatsapp/graph.ts` | Typed Meta Graph API client (send, read receipts, media, signature check) |
| `src/lib/whatsapp/config.ts` | Credential resolution (database row + env fallback) |
| `src/lib/whatsapp/store.ts` | Contacts/messages persistence, idempotency, delivery statuses |
| `src/lib/whatsapp/agent.ts` | AI chatbot: listing search, lead capture, appointment booking, human hand-off |
| `src/lib/whatsapp/inbound.ts` | Webhook payload processing pipeline |
| `src/lib/whatsapp/outbound.ts` | Send + persist in one step |
| `src/app/api/whatsapp/webhook` | `GET` hub verification, `POST` message/status events |
| `src/app/api/whatsapp/config` | Read/update credentials and toggles (dashboard only) |
| `src/app/api/whatsapp/test` | Live connectivity check + optional test message |
| `src/app/api/whatsapp/send` | Human agent replies from the inbox |
| `src/app/api/whatsapp/conversations` | Inbox list and per-conversation transcript |

---

## 2. Database migration

For a fresh Supabase project, follow the [database setup](setup.md#2-initialize-supabase). It applies `rebuild_whatsapp.sql` and its follow-up migrations in order. On an existing installation, review the [upgrade procedure](agency-deployment.md#upgrade-an-existing-deployment) and the [inbox schema upgrades](#inbox-schema-upgrades) before applying any outstanding files.

---

## 3. Environment variables

Required:

| Variable | Notes |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | **Required** — the webhook has no user session |

Optional or feature-specific:

| Variable | Notes |
| --- | --- |
| `NEXT_PUBLIC_APP_URL` | Public HTTPS origin used to form the webhook callback URL |
| `GOOGLE_AI_API_KEY` | Optional Gemini fallback for AI auto-replies |
| `WHATSAPP_CREDENTIAL_KEY` | Base64-encoded 32-byte key for encrypting dashboard-saved credentials |
| `WHATSAPP_VERIFY_TOKEN` | Custom webhook verify token to share with Meta |
| `WHATSAPP_APP_SECRET` | Enables `X-Hub-Signature-256` validation on the webhook |
| `WHATSAPP_GRAPH_VERSION` | Graph API version (defaults to `v21.0`) |
| `WHATSAPP_PHONE_NUMBER_ID` | Single-tenant fallback if you don't want to use the UI |
| `WHATSAPP_ACCESS_TOKEN` | Single-tenant fallback token |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | Single-tenant fallback WABA id |

Credentials saved in the dashboard always take priority over env values.

---

## 4. Meta Developer Console setup

1. Create a **Business**-type app at <https://developers.facebook.com/apps> and
   add the **WhatsApp** product.
2. Under **WhatsApp → API Setup**, copy the **Phone Number ID** and an access
   token. For production, create a System User in Business Settings and generate
   a *permanent* token with `whatsapp_business_messaging` and
   `whatsapp_business_management` permissions — the temporary token expires in 24 h.
3. Configure `WHATSAPP_CREDENTIAL_KEY` and `WHATSAPP_APP_SECRET` on the server. In EstateCall, open **Dashboard → WhatsApp → Settings**, paste the Phone
   Number ID, the WABA ID (optional) and the token, then click **Save credentials**.
   The app immediately validates them against Meta and shows the verified number.
4. Still in Settings, copy the **Callback URL** and **Verify token**.
5. In Meta, go to **WhatsApp → Configuration → Webhook → Edit**, paste both
   values and click *Verify and save*.
6. Click **Manage** next to Webhook fields and subscribe to **`messages`**.
7. Back in EstateCall, turn on **WhatsApp channel**. Enable **AI chatbot auto-reply** if you have configured an AI provider and want automated replies.
8. Click **Test connection** — optionally enter a phone number to receive a real
   test message.
9. Message your WhatsApp Business number from a phone and check that the conversation appears in the inbox. Reply from the dashboard and verify the phone receives it. Test AI replies separately if enabled.

---

## 5. AI chatbot behaviour

The bot is wired in automatically — no extra configuration. On every inbound
message (when the channel is active, auto-reply is on and the conversation is
not paused) it:

- loads the last 24 turns of the conversation for context,
- injects your active, AI-visible listings into the system prompt,
- can call `get_property_info` to run a live filtered listing search,
- can call `collect_lead_info` to create/enrich the CRM lead,
- can call `schedule_appointment` to book a viewing,
- can call `transfer_to_agent`, which **pauses the bot on that conversation** so
  a human can take over from the inbox.

Replies longer than the WhatsApp 4096-character limit are split automatically on
paragraph boundaries. Inbound images, audio, video, documents, locations,
buttons and list replies are all understood and stored; unsupported types get a
polite fallback.

You can pause/resume the AI per conversation with the toggle in the chat header.

---

## 6. Operational notes

- **Idempotency:** Meta retries webhooks. Inbound messages are de-duplicated on
  `wa_message_id` via a unique index, so retries never create duplicate replies.
- **Delivery status:** `sent → delivered → read` (and `failed`) arrive as status
  webhooks and are reflected as ticks in the UI. Statuses never regress if
  webhooks arrive out of order.
- **24-hour window:** Meta only allows free-form outbound messages within 24 h of
  the customer's last message. Outside it, use an approved template — the send
  API accepts `templateName`, `templateLanguage` and `templateParameters`.
- **Signature validation:** set `WHATSAPP_APP_SECRET` to reject forged webhook
  calls. Without it the endpoint accepts any well-formed payload.
- **Legacy URL:** the old `/api/whatsapp` (and `/api/whatsapp/`) callback path is
  rewritten to `/api/whatsapp/webhook`, so an already configured Meta webhook
  keeps working after upgrading.
- **Errors:** the last Graph API error is stored on `whatsapp_config.last_error`
  and surfaced as a banner at the top of the inbox.

---

## 7. CRM features in the inbox

Ported from [wacrm](https://github.com/ArnasDon/wacrm) (MIT) and adapted to this
project's `business_id` tenancy model and design system.

| Feature | Where | Notes |
| --- | --- | --- |
| Conversation status | Thread header dropdown | `open` / `pending` / `closed`, with counts in the sidebar filter pills |
| Status + unread filters | Left panel | All / Unread / Open / Pending / Closed |
| Tags | Contact sidebar + filter row | Colour-coded, created inline, filterable; shown as dots on each row |
| Internal notes | Contact sidebar | Private to your team, never sent to the customer |
| Contact profile | Contact sidebar | Name, email, company — synced to the linked CRM lead |
| Quick replies | Composer lightning button, or type `/` | Arrow keys + Enter to pick; managed inline |

### Behaviour driven by the AI

- When the AI calls `transfer_to_agent`, the thread is set to **pending** and the
  bot is paused, so it lands in the human queue instead of going silent.
- If a customer messages a **closed** conversation, it reopens automatically.
- The unread badge is maintained by a database trigger: inbound messages
  increment it, any outbound reply resets it to zero.

### Contacts and Leads are one record

`contacts.lead_id` links each WhatsApp contact to its CRM lead, and the
migration backfills the link by matching normalised phone numbers. Editing a
name or email in the contact sidebar updates the lead too, so the two lists stay
in sync rather than drifting apart.

### API

| Route | Purpose |
| --- | --- |
| `GET/POST/DELETE /api/crm/tags` | Manage the business's tag vocabulary |
| `POST/DELETE /api/crm/contacts/:id/tags` | Attach / detach a tag |
| `GET/PATCH /api/crm/contacts/:id` | Full CRM record; update profile, status, assignment |
| `POST/DELETE /api/crm/contacts/:id/notes` | Internal notes |
| `GET/POST/DELETE /api/crm/quick-replies` | Saved snippets |

`GET /api/whatsapp/conversations` also accepts `?status=` and `?tag=` filters.

## Inbox schema upgrades

Apply these migrations after the existing WhatsApp schema and before deploying
this version.

- `add_whatsapp_contact_identity.sql`
- `add_whatsapp_delivery_receipts.sql`
- `add_whatsapp_history_index.sql`
- `add_whatsapp_inbox_presence.sql`
- `add_whatsapp_inbox_queues.sql`
- `add_whatsapp_interactive_content.sql`
- `add_whatsapp_private_media.sql`
- `add_whatsapp_reactions.sql`
- `add_whatsapp_reply_context.sql`
- `add_whatsapp_send_attempts.sql`

The receipts migration reconciles callbacks received before the corresponding
outbound row. Send attempts track the durable ID of each inbox submission.
Existing attachment links remain readable alongside new private attachments.

When setting WhatsApp credentials through deployment variables, set
`WHATSAPP_BUSINESS_ID` to the EstateCall business UUID that owns that number.
A single-business database can infer this UUID. On a multi-business database,
each business can also save its own connection in WhatsApp Settings.

Set `WHATSAPP_CREDENTIAL_KEY` to a base64-encoded 32-byte encryption key before
saving credentials. Keep the same key across app instances. Existing credentials
saved as plaintext are readable during rollout and can be re-saved in Settings
to encrypt them. The template picker reads approved templates directly from the
configured WhatsApp Business Account and needs a token with template read access.
