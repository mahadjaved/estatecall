# Automations

Rules that run against your WhatsApp inbox. Each one is a **trigger** ("when
this happens") followed by an ordered list of **steps** ("then do this"). The
model is adapted from [wacrm](https://github.com/ArnasDon/wacrm), rewired onto
EstateCall's `business_id` tenancy, its `contacts` / `messages` tables and the
existing Meta Cloud API integration.

Dashboard → **Automations** (`/admin/automations`).

## Setup

1. Run `supabase/migrations/add_automations.sql` against your project. It is
   idempotent, so re-running it is safe.
2. Connect WhatsApp first (Dashboard → WhatsApp → Settings). Automations send
   through the same phone number ID and access token as the inbox — there is
   nothing extra to configure.
3. Optional but recommended: set `AUTOMATION_CRON_SECRET` and point a scheduler
   at `/api/automations/cron` (see [Wait steps](#wait-steps)).

## Triggers

| Trigger | Fires when |
| --- | --- |
| `new_message_received` | Any inbound WhatsApp message. |
| `first_inbound_message` | The contact's first-ever inbound message. |
| `keyword_match` | The message contains (or exactly equals) one of your keywords. |
| `new_contact_created` | The webhook just created the contact row. |
| `conversation_assigned` | A thread is assigned to someone, from the inbox or by an `assign_conversation` step. |
| `tag_added` | A specific tag is attached, from the inbox sidebar or by an `add_tag` step. |
| `appointment_booked` | A viewing is booked for a phone number matching a WhatsApp contact. |
| `ai_handoff` | The AI assistant escalates the conversation to a human. |

## Steps

**Messaging** — `send_message`, `send_template`. Both send through
`sendAndRecordText` / `sendAndRecordTemplate`, the same functions the inbox
composer uses, so replies appear in the transcript with real delivery ticks and
Meta message ids.

**CRM** — `add_tag`, `remove_tag`, `assign_conversation`,
`update_contact_field` (built-in or custom fields), `update_lead_status`,
`set_conversation_status`.

**AI control** — `pause_ai`, `resume_ai`. These flip the same per-conversation
switches the contact sidebar shows.

**Other** — `notify_team` (dashboard notification), `wait`, `condition`
(if/else, nestable two levels deep), `send_webhook`.

### Placeholders

`send_message`, `send_template` parameters, `update_contact_field` values,
`notify_team` text and webhook bodies all support:

```
{{contact.name}}  {{contact.phone}}  {{contact.email}}  {{contact.company}}
{{message.text}}  {{automation.name}}  {{vars.anything}}
```

Unknown placeholders resolve to an empty string rather than leaking raw
handlebars into a customer-facing message.

## How automations and the AI assistant cooperate

Both can answer an inbound message, so the engine arbitrates. Every automation
has a **"Hold the AI assistant back when this replies"** switch
(`stop_ai_reply`, on by default):

- An automation runs **and** one of its steps successfully sends a WhatsApp
  message → the AI skips its reply for that inbound. The customer gets one
  answer.
- The automation only does non-messaging work (tags, status, notifications) →
  the AI still replies as normal.
- The automation's send **fails** → the AI is *not* silenced, so the customer
  is never left with nothing.
- Turn the switch off to deliberately let both speak.

Dispatch happens in `src/lib/whatsapp/inbound.ts`, after the contact, lead and
inbound transcript row all exist, so a `send_message` step always has a real
conversation to reply into. It is awaited rather than fire-and-forget because
serverless functions freeze once a response is returned.

## Activation guardrails

An automation is only allowed to go live when its trigger and every step are
completely configured — a keyword rule needs keywords, an `add_tag` step needs
a tag, and so on. Attempts to activate an incomplete rule return `400` with a
list of specific problems, which the builder renders above the form. Drafts
(`is_active = false`) may be saved incomplete so you can come back to them.

Without this, a broken rule would activate silently and then produce a failed
log row on every single trigger.

## Wait steps

A `wait` step parks the run in `automation_pending_executions` and returns; the
log shows the run as *Waiting*. Due runs are resumed from two places:

1. `GET /api/automations/cron` — the reliable path. Authenticate with either
   `Authorization: Bearer <CRON_SECRET>` (what Vercel Cron sends) or
   `x-cron-secret: <AUTOMATION_CRON_SECRET>`. Without a secret configured the
   endpoint returns `503` rather than running unauthenticated.

   ```json
   // vercel.json
   { "crons": [{ "path": "/api/automations/cron", "schedule": "*/5 * * * *" }] }
   ```

2. Opportunistically at the end of webhook processing (capped at five runs per
   webhook), so a deployment with no scheduler still makes progress whenever
   traffic arrives.

Claiming flips a row to `running` before work starts, so overlapping
invocations cannot resume the same run twice.

## Safety

- **Tenancy.** Every dispatch verifies the contact belongs to the business
  before any step touches it, and each step re-scopes its write by
  `business_id`. The engine uses the service-role key, which bypasses RLS, so
  these checks are the isolation boundary. RLS policies additionally cover
  browser reads.
- **Tag loops.** `add_tag` re-dispatches `tag_added` automations, so two rules
  that tag each other could loop. Chain depth is capped at 3, and re-applying a
  tag the contact already has is a no-op that fires nothing.
- **SSRF.** `send_webhook` refuses loopback, private, link-local, CGNAT and
  multicast destinations (including `169.254.169.254`), does not follow
  redirects, and times out after 10 seconds.
- **Failure isolation.** A failing automation is caught, recorded in the log
  with the exact error, and never blocks the webhook's `200 OK` to Meta.

## Testing a rule

The **Run** button on a live automation executes it immediately against your
most recent conversation. This is the real path, not a simulation: messages
really send and tags really apply. For keyword rules the test supplies matching
text automatically. Paused rules refuse to test-run, since they would not fire
in production either.

## Run logs

Every run records one row per step with its outcome — `sent via Meta`,
`tag "Hot lead" added`, or the exact error when something fails. Open a rule's
**Run log** to see them. The list view flags any rule that has failed in the
last seven days.
