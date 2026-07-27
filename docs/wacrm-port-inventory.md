# wacrm → EstateCall port inventory

Reference clone: `/tmp/wacrm-reference` (github.com/ArnasDon/wacrm, MIT).
This file is the Step 1 + Step 2 written output required before implementation.

---

## Step 1 — Reconnaissance: files in wacrm

### Flows (conversational, node-graph)

| Area | Files |
| --- | --- |
| Migrations | `supabase/migrations/010_flows.sql`, `012_flows_increment_counter.sql`, `016_flow_media.sql`, `017_account_sharing.sql` (adds `account_id` + membership RLS to `flows`/`flow_runs`) |
| Runtime lib | `src/lib/flows/{types,engine,fallback,meta-send,validate,templates,edges,layout,admin-client}.ts` |
| Builder UI | `src/components/flows/{flow-builder,flow-canvas,flow-editor-shell,flow-editor-state,header,shared,validation-panel}.tsx`, `src/components/flows/forms/{fields,node-config-form}.tsx` |
| Pages | `src/app/(dashboard)/flows/page.tsx`, `flows/[id]/page.tsx`, `flows/[id]/runs/page.tsx` |
| API | `src/app/api/flows/route.ts`, `flows/[id]/route.ts`, `flows/[id]/activate/route.ts`, `flows/[id]/runs/route.ts`, `flows/templates/route.ts` |
| Integration | `dispatchInboundToFlows()` called from the WhatsApp webhook inbound path before automations |

DB objects: `flows` (name, description, status draft/active/archived, trigger_type
keyword/first_inbound_message/manual, trigger_config jsonb, entry_node_id text,
fallback_policy jsonb, execution_count, last_executed_at), `flow_nodes`
(flow_id, node_key unique per flow, node_type, config jsonb, position_x/y),
`flow_runs` (flow_id, contact_id, conversation_id, status, current_node_key,
last_prompt_message_id, vars jsonb, reprompt_count, timestamps, end_reason,
partial unique index "one active run per (tenant, contact)"),
`flow_run_events` (append-only audit; drives idempotency + run history UI).
RPC `increment_flow_execution_count`.

Node types: `start, send_message, send_buttons, send_list, send_media,
collect_input, condition, set_tag, handoff, end`.

### Automations (linear/branching step engine — wacrm's *other* automation feature)

`supabase/migrations/006_automations.sql`, `007_automations_increment_counter.sql`;
`src/lib/automations/{engine,validate,steps-tree,templates,trigger-meta,meta-send}.ts`;
`src/app/api/automations/{route,[id]/route,[id]/duplicate/route,cron/route,engine/route}.ts`;
`src/app/(dashboard)/automations/**`. Tables `automations`, `automation_steps`
(self-referencing parent_step_id + branch yes/no), `automation_logs`,
`automation_pending_executions` (wait-step queue drained by a cron route).

Triggers: `new_message_received, first_inbound_message, keyword_match,
new_contact_created, conversation_assigned, tag_added, time_based,
interactive_reply`.
Steps: `send_message, send_buttons, send_list, send_template, add_tag,
remove_tag, assign_conversation, update_contact_field, create_deal, wait,
condition, send_webhook, close_conversation`.

The task brief describes "Flows" as having *triggers* (inbound message, new
contact, keyword, schedule) and *steps* (condition/branch, wait, tag, webhook).
That is wacrm's **automations** feature set. wacrm's `flows` feature is the
node-graph chatbot with the visual builder. Both are ported here and unified
under one `/admin/flows` surface (see Step 3 note).

### Team management

| Area | Files |
| --- | --- |
| Migrations | `017_account_sharing.sql` (accounts, account_invitations, `account_role_enum`, `is_account_member()`, RLS rewrite of every tenant table, signup trigger), `018_account_member_rpcs.sql`, `019_invitation_rpcs.sql`, `020_account_sharing_followups.sql` |
| Lib | `src/lib/auth/roles.ts` (roleRank/hasMinRole/can* predicates), `src/lib/account/members.ts` |
| API | `src/app/api/account/members/route.ts`, `members/[userId]/route.ts`, invitation create/revoke/peek/redeem, transfer-ownership |
| UI | `src/components/settings/members-tab.tsx`, `invite-member-dialog.tsx`, `role-meta.ts`, `src/components/auth/require-role.tsx` |

Roles: owner(4) > admin(3) > agent(2) > viewer(1). Invites are link-based, the
token is stored only as a SHA-256 hash and returned in plaintext exactly once.

### App-shell surfaces in wacrm

Sidebar entries for Flows and Automations under the dashboard group; Settings →
Members tab; `/join/[token]` public invite acceptance page.

---

## Step 2 — Mapping to EstateCall

| wacrm concept | EstateCall equivalent |
| --- | --- |
| `accounts` (tenant) | **`businesses`** — already the tenant root |
| `profiles.account_id` + `account_role` | **`business_members(business_id, user_id, role)`** — a real join table (we allow a user in several businesses; wacrm is one-account-per-user) |
| `account_role_enum` | `business_members.role` TEXT CHECK owner/admin/agent/viewer |
| `is_account_member(account_id, min_role)` | `public.is_business_member(business_id, min_role)` — already exists, same rank CASE |
| `account_invitations` | `business_invitations` — already exists, same token_hash design |
| `src/lib/auth/roles.ts` | `src/lib/business/access.ts` — **extended** in this port with `roleRank`/`hasMinRole`/`ACCOUNT_ROLES`/`canManageMembers`/`canTransferOwnership` etc. |
| `requireRole()` server guard | **no equivalent — created** `src/lib/business/require-role.ts` |
| `<RequireRole min>` client gate | **no equivalent — created** `src/components/require-role.tsx` |
| `useAuth().accountRole` | **no equivalent — created** `src/hooks/use-business-role.ts` |
| `contacts` + `conversations` (two tables) | EstateCall merges them: **`contacts`** carries conversation state (`status`, `bot_status`, `unread_count`, `last_message_at`). So a flow run's `conversation_id` collapses into `contact_id`. |
| `messages.message_id` (Meta id) | `messages.wa_message_id` |
| `messages.content_type` / `interactive_reply_id` | `messages.message_type`; **added** `messages.interactive_reply_id` |
| `tags` / `contact_tags` | identical names, keyed by `business_id` |
| `deals`/`pipelines` (create_deal step) | no CRM pipeline — replaced by a **`create_ticket`** step against our `tickets` table |
| `send_template` step | `sendAndRecordTemplate()` in `src/lib/whatsapp/outbound.ts` |
| `engineSend*` via `whatsapp_config` | `src/lib/whatsapp/{graph,outbound,config}.ts` |
| `supabaseAdmin()` | `createServiceClient()` in `src/lib/whatsapp/supabase.ts` |
| Vercel-cron drained `automation_pending_executions` | **no equivalent** — the timer-driven features were dropped, so there is no cron route (see "Operating the flow engine — no cron") |
| `@xyflow/react` + `@dagrejs/dagre` | **installed** (we had no node/graph library) |

### What our Team Management was missing (the "unfinished" part)

Present before this port: schema, members/invitations/transfer API routes,
`/join/[token]`, a members section in Settings.

Missing / broken, fixed here:
1. No shared role-rank helper — `access.ts` only had three ad-hoc booleans, so
   "admin may not demote another admin" style rules were duplicated per route.
2. **No server-side RBAC on anything other than the team routes.** Every other
   write route (contacts, tags, quick replies, tickets, whatsapp send/config, AI
   config/knowledge) used the service-role client, which bypasses RLS — a
   `viewer` could POST and it would succeed. Fixed with `requireRole()`.
3. No client-side role gate component/hook, so the settings UI rendered
   management controls before the role was known.
4. `getAccessibleBusiness()` preferred an *owned* business and never reported the
   real membership role for a user who both owns one business and was invited to
   another; also returned `viewer` as fallback for any membership row.
5. No `/admin/team` route — team management was only reachable by scrolling the
   Settings page.

---

## Step 3 note — Flows unification

wacrm ships Flows and Automations as two separate features with two separate
builders. EstateCall gets **one** feature, `/admin/flows`, whose data model is
the union:

* `flows` + `flow_nodes` + `flow_runs` + `flow_run_events` — the node graph and
  its visual builder (ported from wacrm Flows).
* Trigger set extended with wacrm Automations' `new_contact` trigger, in
  addition to `keyword`, `first_inbound_message`, `inbound_message` and
  `manual`.
* Node set extended with wacrm Automations' `webhook` step (SSRF-guarded HTTP
  POST), plus `create_ticket` in place of `create_deal`.
* **Not ported: anything needing a periodic tick.** wacrm's `wait` step and
  `schedule` trigger are both driven by a cron endpoint; see "No cron" below.

This avoids shipping two overlapping builders and two overlapping run-log
screens in an app that has one messaging pipeline.

## Substitutions (infrastructure wacrm has that we don't)

| wacrm | EstateCall substitute | Why |
| --- | --- | --- |
| Separate `conversations` table | `contacts` row | our schema merges the two; a run stores only `contact_id` |
| `create_deal` step (pipelines/deals) | `create_ticket` node writing to `tickets` | no deals/pipelines in this product |
| shadcn `Sheet`/`Button`/`Badge` primitives | our `card-surface` / `btn-primary` / `input-field` component classes in `src/styles/globals.css` | we have no shadcn install |
| `next-intl` translated strings | literal English strings | app is single-locale |
| Vercel Cron for the wait queue | **not ported** — no timer-driven features, so no cron endpoint and no `vercel.json` cron entry |
| `profiles.beta_features` gating ("Flows (Beta)") | **not ported** — Flows ships unflagged and with no "Beta" tag, per instruction |

---

## Operating the flow engine — no cron

The flow engine is **entirely event-driven**: every advance happens on
the inbound-message path (or on an explicit "Run now" / `new_contact`
dispatch). There is no timer, no background worker, no cron endpoint and
no scheduling secret to configure. Deploy the app and flows work.

This is a deliberate removal of the cron feature that the original port
carried over from wacrm. Three things went with it:

| Removed | What it did | Why it went |
| --- | --- | --- |
| `wait` node | parked a run in `flow_pending_runs` until a cron tick resumed it | needs a periodic tick |
| `schedule` trigger | fanned a flow out to contacts when `flows.next_run_at` came due | needs a periodic tick |
| idle-run sweep (`on_timeout_hours`) | retired runs left idle too long | needs a periodic tick |

Everything else is untouched and still supported:

* **Triggers** — `keyword`, `first_inbound_message`, `inbound_message`,
  `new_contact`, `manual`.
* **Nodes** — `start`, `send_message`, `send_buttons`, `send_list`,
  `send_media`, `send_template`, `collect_input`, `condition`, `set_tag`,
  `webhook`, `create_ticket`, `handoff`, `end`.
* **Fallback policy** — `on_unknown_reply`, `max_reprompts`, `on_exhaust`.

### Migrating an existing database

Run `supabase/migrations/remove_flows_cron.sql`. It drops
`flow_pending_runs` and `flows.next_run_at`, tightens the `trigger_type`
and `node_type` CHECK constraints, and migrates existing rows rather
than breaking them:

* saved `wait` nodes are spliced out — every edge pointing at one is
  repointed at whatever the wait node pointed to (chains of consecutive
  waits collapse), then the node is deleted;
* runs parked on a wait node are moved forward to the resume step;
* `schedule` flows become `manual` drafts, so they stop looking live
  while doing nothing.

The migration is schema-adaptive on one point: the flow's entry-pointer
column. This repo's `add_flows.sql` names it **`entry_node_key`**, but
databases provisioned from the upstream wacrm schema name it
**`entry_node_id`** (same meaning — a TEXT `node_key`, not a UUID). The
migration detects which one is present and updates whichever it finds.

It also refuses to fail on data it doesn't own: the `trigger_type` and
`node_type` CHECK constraints are only tightened when every existing row
already satisfies them. A database carrying node types this app never
implemented (wacrm's `create_deal`, `assign_conversation`, …) gets a
NOTICE pointing at `reconcile_flows_schema.sql` instead of an aborted
migration.

### Reconciling a schema that drifted from the app

If your `flows` table came from wacrm's schema rather than this repo's
`add_flows.sql`, more than the entry pointer may differ — wacrm uses
`account_id` where this app uses `business_id`, carries a NOT NULL
`conversation_id` this app never populates, and ships node types this
app doesn't implement. The application would fail against any of those.

Two files handle it:

| File | What it does |
| --- | --- |
| `check_flows_schema.sql` | **Read-only.** Prints a column-by-column verdict — `OK` / `MISSING` / `RENAME` / `EXTRA` — so you can see the drift before changing anything. |
| `reconcile_flows_schema.sql` | Converges the schema onto what the app expects: renames `entry_node_id`→`entry_node_key` and `account_id`→`business_id`, adds missing columns, drops the cron leftovers, resets the CHECK constraints (migrating offending rows first — unsupported node types become a no-op `end`), recreates the `increment_flow_execution_count` RPC, and re-asserts indexes and RLS. |

Both are idempotent, and `reconcile_flows_schema.sql` repeats the cron
cleanup, so running it alone is sufficient — the two files converge to
the same state in either order.

Historical `flow_runs.status = 'timed_out'` rows and
`flow_run_events.event_type IN ('waiting','timeout')` rows are
deliberately preserved — nothing writes them any more, but the
run-history screen still renders them.
