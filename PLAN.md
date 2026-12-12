# EstateCall Flow Mode implementation plan

## Project status

| Item | Status |
|---|---|
| Repository | [mahadjaved/estatecall](https://github.com/mahadjaved/estatecall) |
| Blueprint and audit | `REAL_ESTATE_CRM_BLUEPRINT(1).md`, `estatecall-flow-state-audit.md`, and `flowstate prompt.txt` |
| Audit baseline | [22147b29](https://github.com/mahadjaved/estatecall/commit/22147b29eab60bee2d126f93db3b78f4cd37b1d2) |
| Implementation plan baseline | [7f858d0f](https://github.com/mahadjaved/estatecall/commit/7f858d0f0163a047b5af76ea46b11f941d461b6d), reviewed December 12, 2026 |
| Phase 1 | Implemented, [PR #83](https://github.com/mahadjaved/estatecall/pull/83) merged as `65f40c6d`. Mahad confirmed it is working. |
| Phase 2 | [PR #85](https://github.com/mahadjaved/estatecall/pull/85) merged. See [Agency deployment and handover](docs/agency-deployment.md). |
| Phase 3 | [PR #87](https://github.com/mahadjaved/estatecall/pull/87) merged. See [CRM client identity and linked history](docs/crm-identity.md). |
| Phase 4 | Shared booking merged in [PR #89](https://github.com/mahadjaved/estatecall/pull/89) at `0043faa`. See [booking rollout and rollback](docs/crm-booking.md). Requires a rehearsal on a restored staging project and live-channel verification before upgrade. |
| Phase 5 | Independent work merged in [PR #88](https://github.com/mahadjaved/estatecall/pull/88) at `c058fd4`. See [CRM opportunities, next actions, and consent](docs/crm-opportunities.md). Automatic task transitions from bookings remain an integration follow-up. |
| Phase 6 | Today, search, personal drafts, and Flow Mode implemented for review. See [Flow Mode rollout](docs/crm-flow-mode.md). |

This is the working project plan. Update this status table after each approved phase with the merged revision, verification results, and remaining work. The baseline findings below describe the revision originally reviewed. Check the current branch and the latest applicable changes before executing a phase. Keep each approved phase independently reviewable and report what changed, what was verified, and what is pending.

## 1. Product direction and delivery sequence

An agent opens Today, sees the next important action and its reason, works with the relevant client, property, conversation, and viewing, then resumes in the same context after an interruption. Today surfaces work. Flow Mode executes it. Clients hold relationship history. Opportunities describe what a client is trying to accomplish. Every unfinished action has recoverable state and an owner or an explicit unassigned state.

Keep the redesigned WhatsApp inbox, Schedule, Viewings, Listings, website builder, and WhatsApp Flows. Extend them with shared write paths and contextual actions. Keep a single versioned codebase and one deployment per pilot agency.

| Phase | Deliverable | Priority |
|---|---|---|
| 1 | Reliable saves and truthful UI feedback | P0 |
| 2 | Agency isolation, permissions, and a repeatable deployment baseline | P0 |
| 3 | Unified client identity and relationship history | P0 |
| 4 | Unified booking, rescheduling, and scoped customer access | P0 |
| 5 | Buyer and seller opportunities, requirements, and durable next actions | P1 |
| 6 | Today, scoped record search, and resumable Flow Mode | P1 |
| 7 | Mobile outcomes, end-of-day review, reporting, and pilot rehearsal | P1 |
| **Pilot** | **Inquiry → human response → qualification → viewing → follow-up** | **Release gate** |
| 8 | Durable automation, consent-aware outreach, and contextual AI | P1 |
| 9 | Property matching and sharing, seller intake, and additional acquisition | P2 |
| 10 | Representation, offers, and negotiations | P2 |
| 11 | Transactions, commission, and post-closing | P2 |
| 12 | Additional channels, marketing, integrations, and optional shared hosting | Conditional |

## 2. Repository baseline and evidence

At the planning revision, `main` was three commits and 14 changed files ahead of the audit. PR #81 refactored Schedule into day, week, month, and upcoming views with status, assignment, and search filters. It introduced paginated range reads, abort and error handling, and a checked appointment dialog with local date validation and stale-edit detection based on the original time and status. It also moved the assistant to the top-right dashboard area, revised appearance presets, and added accent tests. The comparison included no schema changes. Reuse the new calendar and appearance work. [Comparison](https://github.com/mahadjaved/estatecall/compare/22147b29...7f858d0f) · [PR #81](https://github.com/mahadjaved/estatecall/pull/81)

The root README contained only `test`. The source review found no applicable `AGENTS.md`, `CLAUDE.md`, or Copilot instructions in the checked paths. Consult `docs/deployment-notes.md`, `docs/whatsapp-setup.md`, `docs/ai-agent.md`, `docs/native-website-voice.md`, `docs/personal-assistant-plan.md`, and `package.json`. The original audit and plan were source reviews. Deployed migration state, credentials, provider behavior, and end-to-end deployment behavior require separate verification.

Dashboard source paths below use `admin/` as shorthand for `src/app/(dashboard)/admin/`. API routes live under `src/app/api/`. Proposed names in the later sections are implementation targets.

| Surface | Baseline and decision |
|---|---|
| Agency access | Existing Supabase authentication, membership, invitations, branding, and module permissions. Reuse `src/lib/business/access.ts`, `require-role.ts`, `src/lib/permissions.ts`, `src/hooks/use-business-access.ts`, and `/api/account/{brand,invitations}`. |
| Today | Keep `admin/todays-brief.tsx` and Overview. `/api/dashboard/brief` supports local day boundaries and agent scope, but uses a 24-hour lead-age proxy and broad links. Replace the proxy with due work and add record-level actions. |
| Inbox | Keep `admin/whatsapp/page.tsx` and `contact-sidebar.tsx` with cursor pagination, realtime and polling, queue filters, human and AI replies, templates, reply-window handling, media, reactions, assignment, and delivery state. Drafts are in memory. Reuse durable send attempts and receipts in `/api/whatsapp/send`. Persist the request ID across reloads for the same logical send. |
| Clients | `admin/leads/page.tsx` supports manual capture, stages, details, notes, and custom fields. `fetchExpandedData` uses loose text matching. `/api/chat` can fall back to a name match. `contacts.lead_id` and `resolve_whatsapp_contact` already exist, but `ensureLead` searches by phone and picks one row. WhatsApp identities without phones also need a CRM path. Replace matching and profile writes while retaining source-specific capture. |
| Listings | Keep the catalog, attributes, photos, availability, publish, featured, and AI visibility controls. The built-in manager is coupled to the website builder. Add client-specific matching, shortlist, and actual share history later. |
| Viewing entry points | Schedule's `AppointmentDialog.submit` checks the result but writes directly. Viewings has separate creation and unchecked reschedule decisions. `/api/book-appointment` checks conflicts before inserting, WhatsApp checks separately and can proceed when its check fails, and `/api/widget/appointments` writes independently. Website voice stores a request as `scheduled` despite requiring team approval. Replace divergent writes with one booking contract. |
| Website chat and portal | The chat widget can claim email confirmation without delivery evidence. The `schedule_appointment` branch in `/api/chat` reports success regardless of the insert, and `src/ai/tools.ts` does not currently declare the function. Verify callers before handling the dormant branch. The portal matches by supplied email. `/api/appointments/manage` appears to omit the table selection in its update chain. Replace with verified scoped access. |
| Assignment and reporting | Keep `src/lib/whatsapp/routing.ts`, `/api/operations/assign`, notifications, and Sales Agents. Related records can be assigned separately. Today and Sales Agents use different first-response definitions. Align the events and preserve ownership history. |
| Flows and AI | Keep `src/lib/flows/engine.ts` with current triggers, branching, tags, tickets, handoff, and history. `remove_flows_cron.sql` removed scheduled triggers, timer nodes, and idle sweeps. Dashboard assistant `preview.ts` is a placeholder. Reuse the provider abstraction and AI usage records for reviewed CRM proposals later. |
| Search | `GlobalSearch` and `search/registry.ts` offer static commands and navigation. Extend with permission-scoped records and return-to-origin behavior. |
| Phase 1 corrections | Client and viewing creation now require a returned row and protect against concurrent submits. The viewing notification is attempted after persistence and references the viewing. Listings verifies affected rows, uses saved values, and resets all filters. Earlier unchecked-write defects on those paths are addressed. [PR #83](https://github.com/mahadjaved/estatecall/pull/83) |

Source anchors for the original review include the [calendar dialog](https://github.com/mahadjaved/estatecall/blob/7f858d0f/src/app/%28dashboard%29/admin/calendar/appointment-dialog.tsx), [lead history](https://github.com/mahadjaved/estatecall/blob/7f858d0f/src/app/%28dashboard%29/admin/leads/page.tsx#L220-L259), [WhatsApp client matching](https://github.com/mahadjaved/estatecall/blob/7f858d0f/src/lib/whatsapp/store.ts#L280-L318), [WhatsApp send attempts](https://github.com/mahadjaved/estatecall/blob/7f858d0f/src/app/api/whatsapp/send/route.ts#L191-L229), [brief rules](https://github.com/mahadjaved/estatecall/blob/7f858d0f/src/app/api/dashboard/brief/route.ts#L94-L163), and [deployment notes](https://github.com/mahadjaved/estatecall/blob/7f858d0f/docs/deployment-notes.md).

## 3. Blueprint coverage

### §1 — Real estate lifecycle

| Stage | Current behavior and plan |
|---|---|
| Acquisition | Website, chat, voice, WhatsApp, and manual intake exist. Capture attributable, idempotent inquiries in Phase 3. Add social, referral, campaign, CSV, and portal sources in Phase 9 as demand warrants. |
| Conversion | Current lead stage is a label. Add qualification and separate opportunities in Phase 5. |
| Buyer and seller work | Listings and bookings exist. Connect requirements, viewing outcomes, property matches, and offers in Phases 4–10. |
| Contract, closing, commission | Dedicated coordination is missing. Add an accepted-offer handoff and configurable milestones in Phase 11. |
| Retention | Existing client history supports repeat business. Add one post-closing schedule and link returning interests as new opportunities in Phase 11. |

### §2 — The agent's day

Today combines actionable inquiries, urgent conversations, due tasks, and scheduled work in Phase 6. Prospecting moves through calls, replies, and follow-ups in the same queue. Consultation prep presents confirmed requirements, recent communication, properties, and appointments in Phases 5–7. Schedule remains the time view. Phase 7 brings mobile directions, calling, notes, viewing outcomes, and tomorrow's work. Add transaction deadlines in Phase 11 and validated marketing in Phases 9 and 12. Use the agent's timezone and actual due times. The blueprint's sample working hours are illustrative.

### §3 — Lead to close

| Inquiry step | Existing capability | Decision and phase |
|---|---|---|
| Arrival and attribution | Channel-specific capture | Shared inquiry event with source, campaign or referral, provider key, and known listing in Phase 3. Branded forms, CSV, and signed feeds in Phase 9. |
| Identification | Partial linked identities | Phase 3 canonical resolution, provisional clients, and ambiguity review. |
| Assignment | Fixed, listing-based, and round-robin WhatsApp routing | Phase 3 shared assignment, eligible-agent rules, owner queue and reason when unassigned. |
| First reply | WhatsApp drafts, templates, and send states | Phase 6 contextual composer, manual call option, separate human and bot events. |
| Qualification | Notes, custom fields, and some AI data collection | Phase 5 structured requirements. Phase 8 reviewed extraction from messages and notes, with source references. |
| Intent and priorities | Tags and lead stage | Phase 5 buyer/seller opportunity and explicit stage. Phase 6 priority based on deadlines and waiting. |
| Follow-up | Waiting flags and lead-age proxy | Phase 5 owned dates, completion, and snooze. Phase 6 real due work in Today. |
| Consultation | Channel-specific booking | Phase 4 shared booking, Phases 5–7 prep and workflow context, Phase 9 branded availability link. |
| Representation | Converted lead stage | Phase 5 guided activation and representation status, Phase 10 agreements, document links, and configurable gates. |

Client fields include name, primary phone and email, original source, owner, channel preference, and interaction history. Inquiries capture source, referral, campaign, and external event. Opportunities capture intent, interest, budget bounds and currency, areas, property type, bedrooms, amenities, move date, cash or financing, preapproval, purchase timeline, and a related seller opportunity when applicable. Tasks own next actions. Channel and purpose-specific consent history records opt-ins, opt-outs, evidence, and effective time.

| Buyer stage | Plan |
|---|---|
| Consultation, representation, financing | Requirements and next action in Phase 5, contextual brief in Phases 6–7, agreement document and configurable prerequisite in Phase 10. |
| Search and shortlist | Existing inventory plus deterministic matches and branded collection in Phase 9. |
| Showing and feedback | Phase 4 shared booking, Phase 7 mobile outcomes and invitation/confirmation state as supported by the configured channel. |
| Offer preparation, negotiation, acceptance | Phase 10 offers, terms, deadlines, revisions, and checklists. Phase 11 transaction follows one accepted offer. |

| Seller stage | Plan |
|---|---|
| Consultation and property assessment | Phase 5 goals and timeline, Phase 9 property intake. |
| Market analysis | Agent-entered comparable properties and valuation notes in Phases 9–10. Provider pricing data depends on valid agency access. |
| Agreement, checklist, listing live | Phase 10 representation and signing state. Phases 9–10 photography, repairs, staging, and other preparation. Publish through current Listings and website. |
| Showings and offers | Shared viewing lifecycle in Phases 4 and 7. Phase 10 compare competing offers and preserve negotiation history. |
| Acceptance | Explicit, versioned acceptance in Phase 10 and transaction creation in Phase 11. |

Transaction templates cover executed agreement, earnest money, inspection and resolution, appraisal, financing, title and closing documents, walkthrough, closing, and commission. Each applicable milestone has due date, responsible person, dependencies, documents, reminders, and audit history. Derive progress from applicable milestones and require agency-confirmed dates.

Post-close defaults are a congratulations task on closing, review request after three days, check-in after thirty days, update after six months, anniversary at one year, and annual relationship check-in thereafter. New intent starts another opportunity on the original client. Start with reviewed tasks. Automatic sending requires eligible channel, consent, and enabled policy.

### §4 — Flow Mode

Desktop places the queue and progress on the left, active task and conversation in the center, and expandable client, requirements, property, viewing, and AI context on the right. Mobile uses one primary surface with collapsible context and a sticky action area. Each item explains why it is due. Provide a recommended action, templates and defaults, safe local feedback, and explicit override. Advance after a confirmed action, preserve drafts and position, suppress routine popups while retaining urgent alerts, and show completed, deferred, and remaining work. Undo applies to reversible internal actions such as restoring a deferred task. Provide keyboard equivalents, preserve text entry, and restore focus on close.

### §5 — Interface

Keep existing navigation. Extend Overview as Today, WhatsApp as Inbox, Clients for relationships and early opportunities, Listings for inventory, Schedule for time, Viewings for operational appointment work, Settings for branding and access, and Overview/Sales Agents for metrics. Add a focused Flow Mode workspace. Keep conversational Flows and introduce CRM recipes later. Expand transaction, marketing, and multichannel surfaces when regular use justifies dedicated navigation.

### §6 — Subscription consolidation

| Category | Decision |
|---|---|
| CRM | Clients and opportunities in Phases 3–7. |
| Task tools | Next actions in Phase 5, milestones in Phase 11. |
| Booking pages | Shared booking in Phase 4 and branded availability in Phase 9. |
| Spreadsheets | Structured records and CSV import in Phases 3 and 9. |
| Automation tools | Durable jobs and recipes in Phase 8. |
| Email campaigns | Delivery and campaign integration in Phase 12. |
| Shared inbox | WhatsApp in Phase 6, additional channels in Phase 12. |
| Transaction workspaces | Phase 11. |
| Document storage | Private references and provider integrations in Phases 10–11. |
| Lead forms | Phase 9. |
| General AI chat | Contextual CRM assistant in Phase 8. |
| Link pages | Branded agent profile in Phase 12. |
| Social publishing | Provider integration in Phase 12. |
| Website builder | Preserve the existing builder. |
| E-signatures | Integrate an approved vendor in Phases 10–12 when justified. |

Outsource telephony, message delivery, MLS and property portal feeds, and signing infrastructure to providers.

### §7 — AI

Reuse `generateReply`, `parseGeneration`, `knowledgeContextFor`, and `logAiUsage` in `src/lib/ai/generate.ts`. Prioritize summaries, reviewed requirement extraction, human-edited message drafts, rule-based next actions with optional AI explanation, listing descriptions, and an optional brief narrative. Add read-only natural language search after scoped lookup. Document summaries follow private storage. Transcription extends established voice paths. Keep existing configured conversational AI and make voice expansion separately priced. Defer AI video. Set per-agency usage budgets, cache by input revision and model config, minimize context, validate structured output, and record reviewed changes. Every core workflow has a manual path.

### §8 — Automation

Keep conversational WhatsApp Flows. Extend the booking dispatcher into one durable PostgreSQL job runner in Phase 8. Triggers include intake, reply, stage change, task completion, viewing, deadlines, scheduled time, and closing. Conditions include source, ownership, stage, consent, elapsed time, budget, response, and custom fields. Actions include tasks, notifications, assignment, updates, drafts, approved delivery, and integration calls. Offer preconfigured forms first. Show execution, retries, pause, cancellation, and reason codes. Route any later scheduled Flow nodes through the same runner.

### §9 — Data structure

Preserve Supabase and the existing tables. Implement the client, inquiry, opportunity, property, appointment, task, transaction, automation, AI, and audit relationships in Section 5. A single person can buy and sell concurrently and return years later.

### §10 — White-label architecture

Use one application version with independent agency deployments, databases, storage, domains, branding, memberships, sender configuration, and provider credentials. Include booking and portal settings, templates, legal policies, and backup and restoration procedures as relevant. Shared hosting requires a separate architecture decision with explicit agency resolution and isolation checks.

### §11 — Stack

Use current Next.js App Router, TypeScript, Tailwind, Radix, forms, date-fns, Supabase Auth/Postgres/Storage, Zod, React state and existing Zustand where appropriate, Resend, and WhatsApp. Use PostgreSQL functions for atomic related writes, one PostgreSQL job worker, and existing provider adapters. Keep responsive web first, the current deployment model, and Node tests with PGlite. Add browser automation when cross-surface testing justifies it and verify concurrency on PostgreSQL.

### §12 — Roadmap

Finish foundations and core CRM, deliver the daily workflow, then expand automation and real estate specialization. Recruit pilots during foundations. Defer native apps, a design editor, a replacement website platform, additional autonomous voice products, proprietary signing, accounting, a nationwide listing database, and a generic AI builder.

### §13 — One-time ownership

Default to customer-owned hosting and provider accounts with a one-time software license and optional paid support. A managed alternative can charge setup/license, hosting, metered provider usage, and defined backup and maintenance fees separately. Treat blueprint prices as hypotheses. Validate willingness to pay before adding billing logic. Include domain ownership, backups and restore, exports, provider ownership, updates, and support boundaries in the handover.

### §14 — Working specifications

Keep this plan current. Introduce focused docs as phases ship, such as `docs/product-workflows.md`, `docs/crm-data-model.md`, `docs/booking-contract.md`, `docs/flow-mode.md`, `docs/automation-contract.md`, `docs/agency-deployment.md`, `docs/decisions.md`, and `docs/current-status.md`. Each implementation assignment names the scope, entry points, contracts, tests, and stopping condition. Preserve channel-specific documentation.

### §15 — Pilot validation

Interview 5–10 agents and several agency owners. Observe an actual working day, inquiry arrival, frequently used apps, follow-up, property matching, duplicate entry, forgotten leads and deadlines, costs, required brokerage or MLS systems, switching barriers, hosting preference, and willingness to pay.

| Measure | Initial target |
|---|---|
| Find the next action | Under 5 seconds |
| Manual client creation | Under 20 seconds |
| Post-call note | Under 15 seconds |
| Open conversation history | One click |
| Complete a follow-up | No page switching |
| Active opportunities missing an action | Zero, excluding intentional pauses |
| First useful onboarding action | Within 10 minutes |
| Duplicate confirmed bookings, incorrectly linked same-name clients, or lost acknowledged drafts | Zero in acceptance scenarios |

Measure time from inbox entry to a next action and confirmed booking, opportunity coverage, waiting conversations, and failed or duplicate bookings before and after rollout. The targets are usability hypotheses.

### §16 — Positioning

Prove one workspace through a complete inquiry workflow, continuity through reliable resume, contextual AI through reviewed suggestions that reduce typing, and ownership through export and restore. Pilot priorities are per-agency deployment, clients, thin buyer/seller pipelines, WhatsApp, Today and Flow Mode, then reusable automation and contextual AI. Claims about improved closing rates depend on pilot evidence.

## 4. End-to-end agent workflow

1. **Inquiry.** Sarah asks via WhatsApp about a three-bedroom house in Austin. The webhook resolves the agency, deduplicates the provider message, links the channel and canonical client, records the inquiry and the listing if known, and applies routing. Unclear identity or property enters review. Owners can see unassigned work and why routing failed.
2. **Today.** The assigned agent opens an exact first-response task with wait time, source, listing, and the reason it is urgent. Reply opens the real thread with recent messages, current availability, requirements, history, and any viewings. Defer changes the due time. Skip affects only the session.
3. **Reply.** The agent edits an optional draft and sends through the existing composer. Record human response after provider acceptance. Delivery remains a separate state. A definite failure keeps the draft editable. An uncertain result retains the same request ID and reconciles the existing attempt before another send. Offer approved templates when the service window is closed or let the agent log a call.
4. **Qualification.** Sarah is preapproved, wants three bedrooms, budgets USD 450,000–550,000, and plans to move in three months. The agent saves those requirements to a buyer opportunity and sets Arrange viewing as its primary next action.
5. **Viewing.** Book viewing opens the shared dialog with Sarah, the listing, human assignee, time zone, duration, representation status, and suggested slots. Confirm Friday at 3 PM. Exactly one viewing saves with those links and the UI returns to Sarah's thread with the viewing in context. Schedule and Viewings display the same ID.
6. **Conflict.** A concurrent reservation yields a typed conflict. Keep the client, listing, duration, and notes, and show alternate slots. A rejected request produces no confirmation. A conflicting reschedule preserves the old reservation and pending decision.
7. **Interruption.** Reopening Today offers Resume with the current item, acknowledged draft, latest messages, and saved viewing. Revalidate access and work eligibility. Explain an item skipped because another user completed it.
8. **Reassignment.** The owner confirms which records and unfinished tasks move. The receiving agent sees context, notification, and assignment history. The previous agent's session loses access as appropriate. Private drafts remain scoped to their original author.
9. **Outcome.** From a phone, the agent sees directions and contact controls, marks the showing complete or no-show, adds an outcome and note, and schedules tomorrow's follow-up. Cancelled viewings and no-shows offer recovery actions.
10. **Deals.** When Sarah wants to offer, use her buyer opportunity and the viewed property. If she is also selling, create a separate seller opportunity with its own property, needs, and next action. Version offers and counteroffers. One accepted offer creates one transaction. Closing marks the opportunity won, records commission state, and creates a retention schedule.

```mermaid
flowchart TD
    Today["Today queue"] --> Work["Open client and task"]
    Work --> Choice{"Agent action"}
    Choice --> Reply["Reply or log contact"]
    Choice --> Qualify["Save qualification"]
    Choice --> Book["Book or update viewing"]
    Choice --> Defer["Defer with a due time"]
    Reply --> Save["Record outcome and next action"]
    Qualify --> Save
    Book --> Save
    Save --> Next["Advance or review session"]
    Defer --> Next
    Work --> Pause["Pause or leave"]
    Pause --> Resume["Restore draft and position"]
    Resume --> Work
```

## 5. Technical design

### 5.1 Services and schema

Use a modular Next.js application and shared server operations. UI and channel adapters validate and resolve caller context, then call the same PostgreSQL operation for atomic business changes. The operation commits domain state, activity, and any durable work together. Dispatch external notifications after commit.

```mermaid
flowchart TD
    Staff["Today, WhatsApp, Clients, Schedule, Viewings"] --> Service["Shared CRM operations"]
    Channels["Website, widget, voice, callbacks"] --> Service
    Service --> Auth["Resolve access and validate"]
    Auth --> SQL["PostgreSQL transaction"]
    SQL --> Records["CRM records and activity"]
    SQL --> Work["Outbox and scheduled jobs"]
    Work --> Delivery["Authorized provider calls"]
```

| Area | Existing and proposed data |
|---|---|
| Agency and access | Reuse `businesses`, `business_members`, agency settings, integrations, and Storage. |
| Canonical relationship | Keep `leads.id` as the client. Add version, optional preference, interaction projection and archived/merged state. Keep `contacts.lead_id`, WhatsApp channel identity and messages. |
| Identity and history | Add `client_identities` with unique active trusted key on agency, kind and normalized value, `crm_inquiries` unique on agency, source and external event ID, `crm_identity_reviews` with one open review per ambiguous capture, explicit transcript and appointment links, and immutable `crm_activities` with unique event keys. |
| Booking | Extend `appointments` with client, opportunity, listing, human assignee, end time, timezone, source, kind, outcome, and version. Extend `reschedule_requests` with proposed time and appointment version and decision details. Add `crm_commands` unique on agency and request ID with a payload fingerprint and saved result. Add `crm_outbox` unique on event, channel and operation. |
| Opportunities and tasks | Add `crm_opportunities`, `crm_requirements` unique per opportunity, and `crm_tasks` with assignee, state, due time, version, and resource refs. Use a partial unique key for an open primary task and enforce presence during business transitions. |
| Consent | Add immutable `crm_consent_events` for client, channel, purpose, evidence, timestamp, and status. Project current preferences and eligibility. |
| Flow Mode | Add `crm_drafts` unique on agency, user, draft type and context, `crm_flow_sessions`, and `crm_flow_session_items` unique on session and stable work-item key. |
| Automation and AI | Add `crm_jobs` with a unique job key, due time, lease and execution state, and `crm_ai_proposals` with target version and approval details. Reuse usage logs. |
| Property and transactions | Add `crm_property_matches` unique on opportunity and listing, shares linked to real messages, and property records when seller intake or relisting needs them. Add `crm_offers` and immutable versions, `crm_transactions` unique on accepted offer, `crm_milestones`, and private document references. |

New agency-owned records use UUID keys, `business_id`, actor and owner where applicable, timestamps, status checks, query-driven indexes, and RLS. Use composite same-business references for linked resources. Mutable records carry a version for conditional updates. Proposed modules live in `src/lib/crm/{identity,clients,assignments,opportunities,tasks,activity,consent}.ts`, `src/lib/bookings/{service,availability,transitions}.ts`, `src/lib/flow-mode/{queue,session,drafts}.ts`, and `src/lib/jobs/{worker,recipes}.ts`.

### 5.2 Identity, editing, and assignment

`resolveClient` takes trusted business context, source and unique event, an authorized existing client ID or trusted channel identity when available, claimed contact details, and optional listing. It returns client/inquiry IDs, resolution type, review ID, and creation status. Prefer an explicit authorized client ID, then trusted channel identity, then verified unique phone or email. Normalize phones with country context and retain display input. Normalize email without provider-specific guessing. Conflicting or ambiguous matches go to review. Unverified website claims can identify candidates for staff review and provide no access to private history.

```text
begin transaction
  claim source event and return the stored result on replay
  resolve authorized reference and trusted identities
  if identifiers conflict, save inquiry and open review
  otherwise link the supported match or create a provisional or confirmed client
  save identity, inquiry and activity
commit
```

Use transaction serialization or unique-key conflicts for simultaneous capture. Both profile editors use the same operation. Omitted fields stay unchanged, explicit null clears optional profile values, name remains nonempty, and editing the display phone does not replace the trusted WhatsApp identity. Preserve confirmed values and review any collision. Backfill valid `contacts.lead_id` and native voice references first, then evidence-supported matches. Leave ambiguous or unknown legacy records available for review. A later merge moves explicit references atomically and records the action.

Share assignment across `assignChat`, fixed/listing/round-robin rules and `/api/operations/assign`. Verify an eligible active assignee, define the exact linked work to move, and write ownership and assignment events. Preserve historical actors and distinguish relationship owner, conversation agent, and individual task owner.

### 5.3 Booking

Proposed `mutateAppointment` accepts create, approve request, reschedule, request/approve/deny reschedule, cancel, complete, and mark no-show commands. Input includes stable `requestId`, appointment ID and expected version for updates, client ID for confirmed CRM viewings, listing ID for a specific inventory showing, optional applicable opportunity, authorized human assignee, explicit ISO instant, valid IANA zone, allowed duration, kind (showing or buyer/seller consultation), trusted derived source, notes and applicable outcome.

Use the existing `assigned_to` convention for human calendar ownership. Existing `agent_id` can refer to AI configuration. Default to 45 minutes, 15-minute start intervals, configurable working hours and a human-agent reservation resource. Listing exclusivity is optional. Store UTC instants and the display timezone. Use half-open intervals to permit adjacent bookings.

`pending` is an unreserved request. Approval reserves as `scheduled`. Customer confirmation moves to `confirmed` where supported. Reserved viewings can complete, cancel, or become `no_show`. Existing SQL supports `no_show`. Align the status constraints, selectors, brief, and calendar filters. Reschedule updates the same appointment. A request reserves no alternative time until approved and preserves the original slot until an atomic change commits.

```text
begin transaction
  authorize actor and scope
  claim command key, verify fingerprint and replay matching result
  lock affected appointment and reschedule or confirmation record
  check version, transition, linked records, and authorized human
  validate interval and enforce overlap at the database
  write appointment and any reschedule decision
  write activity, outbox record, and command result
commit
```

Prefer a PostgreSQL range exclusion constraint for overlapping active reservations when supported. Backfill duration from the legacy 45-minute convention. Flag unresolved owners and clashes for review before enforcement. Availability results are suggestions. The transaction decides the actual reservation.

| Outcome | Contract |
|---|---|
| Created or replayed | 201/200 with same canonical viewing ID and current notification state. |
| Invalid field | 400 and field feedback. |
| Forbidden or unavailable | 403/404 and refresh access without exposing private resource data. |
| Conflict | 409 for slot conflict, stale version, or fingerprint mismatch. Keep form state and offer appropriate review or alternatives. |
| Invalid state change | 422 with the reason. |
| Temporary failure | 503 with retained draft and safe retry using the same request ID and unchanged payload. |

Keep WhatsApp booking previews and `repair_whatsapp_appointment_drafts.sql` prerequisites. Bind YES/NO to a draft version or immutable token. Replaying a confirmation returns the original appointment. An old YES cannot confirm a replacement draft. Separate appointment persistence from sent, failed, or unknown confirmation delivery. Use opaque, expiring, revocable portal access scoped to the permitted appointment. If scoped self-management is unavailable, use agent-assisted changes. Confirm the consuming embedded-widget contract for `/api/appointments/confirm`, which currently writes `completed`.

### 5.4 Opportunities and tasks

Buyer stages cover inquiry, qualification, consultation, active search, viewing, offer, under contract, and closed. Seller stages cover inquiry, qualification, consultation, property assessment, listing preparation, listed, offer review, under contract, and closed. Use a separate state (active, paused, won, lost) and retain lead stages for compatibility. An active opportunity requires an owner and one primary next action with a due time. Supporting tasks are allowed. Pause requires a reason and may set a review date.

Tasks are open, in progress, snoozed, completed, or cancelled. Overdue is derived. Use exact due instants and selected timezone, quick dates, and manual call logging. Task completion and any resulting stage, booking, outcome, activity, and replacement primary action commit atomically. Ensure an active opportunity retains its next action. Use conditional versions to prevent double completion. Return a confirmed result before advancing the session.

### 5.5 Today, sessions, and sends

Combine persisted tasks with unanswered inquiries, handoffs, failed or uncertain sends, imminent viewings, reschedule decisions, outcomes due, owner unassigned work, and later milestones. Stable keys deduplicate inquiry and task representations. Rank imminent changes or deadlines first, then unanswered inquiries, overdue commitments and handoffs, due follow-ups and preparation, and housekeeping. Tie-break by due time, wait, creation time and stable ID. Show the reason, support explicit pins, and exclude sensitive or protected traits from ranking. Reading a notification does not complete the work. Distinguish failure from an empty results set.

Keep customer WhatsApp booking drafts separate from personal agent drafts and sessions. Agent drafts store agency, user, context, type, structured content, version, timestamp, authorized media references, and pending send request ID. Debounce autosaves around 500 ms, save at meaningful transitions, surface Saving/Saved/Failed, and protect against two tabs overwriting each other. Retain unsaved state during brief connectivity loss and provide recovery. Persistent device storage requires an agency data policy.

Sessions store selected items and filters, order, current key, completed/deferred references, origin, selected resources, drawer state, and last activity. Revalidate every item on resume. Skip work completed elsewhere with a reason, remove inaccessible reassigned work, and recompute cancelled viewing actions.

```text
persist draft revision and request ID before send
submit the same payload with that ID
on acceptance, clear only the matching draft revision and record action
on uncertain delivery, reconcile the existing attempt before sending again
on definite rejection, retain an editable draft and use a new ID for a corrected attempt
```

### 5.6 Authorization and isolation

Reuse `getAccessibleBusiness`, `requirePermission`, `requireAnyPermission`, `requireOwner`, `isDenied`, `hasPermission`, and `useModuleAccess`. Check each underlying resource independently in Flow Mode. Today requires Overview and record visibility, edits require Clients full, replies WhatsApp full and conversation permission, bookings Schedule or Viewings full, listing changes Listings full, and personal drafts their owner. Assignment needs owner or authorized manager. Automation and documents need corresponding explicit permissions.

For pilots, configure and verify one business and bind public paths and provider connections to it. Resolve a validated public slug where supported, reject mismatches, and replace first-business fallback. Review the website root, chat, widget, public booking, and callbacks together. Test team, public and customer access against isolated fixtures. Before any shared deployment, require verified domains, membership routing, database and Storage isolation, signed file access, provider and AI context isolation, worker and log scoping, agency-scoped exports, and two-agency acceptance tests.

## 6. Phase-by-phase engineering handoff

Before each phase, pin the current revision, review changes since the last checkpoint, and establish baseline failures. Use isolated test data. Use existing tests for the surfaces touched and add specific regressions for new failure behavior. Record any live checks blocked by missing deployment or provider access.

```bash
npm run type-check
npm run lint
npm run test:whatsapp-drafts
npm run test:voice
node --test tests/whatsapp-history.test.cjs
node --test tests/appearance-accents.test.cjs
node --test tests/assistant.test.cjs
npm run build
```

The WhatsApp history suite covers send claims, receipts, identity, queues, and duplicate events. Existing assistant tests include older orb-placement expectations. Use real PostgreSQL for exclusion/booking concurrency in addition to local PGlite tests.

### Phase 1 — Reliable CRM saves and truthful feedback (complete)

**Goal:** Confirm persistence before success feedback in Clients, Viewings, and Listings. Application-only rollout. Revert the implementation commit if necessary.

1. Establish baseline from `7f858d0f`. See the current availability hooks, client constructors, forms and validators before making changes.
2. In `admin/leads/page.tsx`, use `LeadsPage.onSubmit`, `leadSchema`, and `fetchLeads`. Inspect `saveField` and `saveNotes` for existing conventions. Guard duplicate submissions, validate and normalize input, resolve the user and agency, insert and select the saved ID, preserve fields on error or zero rows, close/reset only after success, and release loading in `finally`. A refresh failure after a confirmed insert has separate feedback.
3. In `admin/appointments/page.tsx`, use `AppointmentsPage.onSubmit`, `appointmentSchema`, and `fetchData`. Reference `calendar/appointment-dialog.tsx` and `AppointmentDialog.submit`. Validate the date before conversion and require a returned ID. Create the notification with the appointment reference after persistence. Report secondary notification failure without inviting a second appointment submission.
4. In `admin/listings/page.tsx`, inspect `deleteListing`, `toggleFeatured`, `toggleActive`, and `handleSaved`. Check edit access and agency scope, lock an in-flight mutation, verify the affected row, preserve state on failure, refresh on success, and reset all search, status, and property-type filters.
5. In `admin/listings/[id]/page.tsx`, check `toggleActive`, `toggleVisibleToAI`, `toggleFeatured`, `updateStatus`, `updateAgent`, and `deleteListing`. Render returned state and use it for the Visible to AI/Hidden from AI toast. Navigate only after successful deletion.
6. In `admin/listings/listing-form-modal.tsx`, verify a returned row before calling `onSaved`. Preserve uploads, field mapping, validation, and current callbacks. Reuse the current browser Supabase client, permissions and form controls.
7. Verify normal commits, returned and thrown errors, missing auth and agency, zero affected rows, in-flight duplicate prevention, notification failure, unchanged state/navigation after failure, filter reset and visibility messages. Use `tests/crm-write-feedback.test.cjs` and the relevant baseline commands. Stop after application changes. Migrations, rescheduling redesign, identity, opportunity, AI, and Flow Mode work belong to later phases.

**Outcome:** PR #83 merged. `src/lib/crm/write-result.ts` checks for a returned row, and `tests/crm-write-feedback.test.cjs` has 17 passing tests. Build, type-check, WhatsApp drafts, WhatsApp history, voice, and appearance passed. Lint retained 29 baseline warnings. The assistant suite retained two preexisting layout failures. The implementation turn did not exercise a deployed Supabase/browser setup. Mahad subsequently confirmed the feature is working.

### Phase 2 — Agency isolation, permissions, and deployment baseline

**Goal:** Reproduce a clean agency installation and upgrade, verify team permissions and isolation, and document ownership handover. Depends on Phase 1. Review current `main` and the merged Phase 1 result before editing.

| Order | Task and starting files | Contract and verification |
|---|---|---|
| 2.1 | Inventory `supabase/schema.sql`, `supabase/migrations/`, `docs/deployment-notes.md`, and `docs/whatsapp-setup.md`. Inspect `add_team_access.sql`, `zz_granular_permissions_and_sales_agents.sql`, `zz_appointments_rls_and_contact_fields_fix.sql`, `platform_homepage_and_crm.sql`, `rebuild_whatsapp.sql`, `add_whatsapp_contact_identity.sql`, `add_whatsapp_appointment_drafts.sql`, and `repair_whatsapp_appointment_drafts.sql`. | Produce ordered paths for fresh installs and upgrades, with optional integrations, repair dependencies and retired steps called out. Apply the base schema before dependent migrations. Apply the draft repair after the draft migration. Verify clean install and upgrade with seeded clients, viewings, memberships and WhatsApp-related records retained. |
| 2.2 | Inspect `src/lib/business/{access,require-role}.ts`, `src/lib/permissions.ts`, the site root, widget and public chat/booking routes, and provider configuration. Proposed `src/lib/business/deployment-context.ts`. | Resolve the explicitly configured business or validated public context, then verify the supplied context is bound to that deployment. Return a clear failure when configuration is missing, inconsistent, or ambiguous. Preserve valid website capture and booking. Verify owner, assigned agent, view-only member, and owner-visible unassigned work. |
| 2.3 | Review authenticated and anonymous table policies alongside the existing website, portal and widget callers. | Route intended public operations through scoped server paths before tightening direct access. Keep customer management disabled where scoped customer access cannot be established in this phase. Phase 4 introduces the full portal and shared booking contract. Verify two isolated agency fixtures, denied reads/writes outside scope, and valid public operations via the intended routes. |
| 2.4 | Proposed `docs/agency-deployment.md`. Cover supported provisioning, owner bootstrap, team invites, branded domain, provider verification, exports, backups, restore, upgrade, and handover. | Rehearse a seeded installation, invite an agent, check default access, and restore a backup with linked records intact. Record which provider or deployment steps need live verification. |

**Rollout:** Establish the supported migration order and restore point. Deploy compatible server paths before restricting legacy access. Verify the resulting app and public routes using isolated fixtures. Roll back by restoring compatible scoped paths or pausing the affected public feature. Avoid reverting to public exposure. Phase 2 stops at deployment, routing, access checks, and handover.

### Phase 3 — Canonical client identity and timeline

1. Add proposed `supabase/migrations/add_crm_client_identity.sql` with client identity, inquiry, review, activity, lead version and nullable history links. Use the keys and backfill rules in Section 5.2. Record linked, ambiguous, and unmatched counts while preserving source rows.
2. Implement `src/lib/crm/{identity,clients}.ts` and proposed `/api/crm/clients` and `/api/crm/clients/[id]`. Reuse `resolve_whatsapp_contact`, `upsertContactDetailed`, and explicit contact IDs. In `src/lib/whatsapp/{store,inbound}.ts`, replace the phone-only `ensureLead` lookup with channel-aware resolution. Migrate both capture paths in `/api/chat`, native voice links in `apply_native_voice_action`, profile writes in `/api/crm/contacts/[id]`, and client edits in `admin/leads/page.tsx`.
3. Replace `fetchExpandedData` text matches with paginated explicit links to inquiries, conversations, website transcripts, voice sessions, notes, assignments, and viewings. Send unresolved legacy records to review.
4. Reuse `getEligibleSalesAgents`, `routeAutomaticTransfer`, `assignChat`, `chat_assignments` and the owner assignment API in proposed `src/lib/crm/assignments.ts`. Move the agreed linked records, remove broad phone propagation and log each transfer once.

**Exit:** Same names remain separate. Existing WhatsApp records are reused. Phone-less WhatsApp can resolve a client. Repeated provider events create one inquiry. Conflicting identifiers require review. Both editors clear email consistently. Verification uses existing WhatsApp history and voice tests and proposed `crm-identity.test.cjs` and `crm-assignment.test.cjs`. Deploy new columns first, add backfill, switch compatible readers/writers, then validate. Preserve links and review records when disabling new readers.

### Phase 4 — Shared booking and viewing lifecycle

1. Use additive proposed migrations `add_crm_booking_contract.sql`, `add_crm_booking_operations.sql`, and `add_crm_booking_constraints.sql`. Add duration, links and metadata, command receipts, outbox and state checks. Backfill legacy end times and surface unresolved future bookings for review. Keep IDs and existing reservations.
2. Implement `/api/crm/appointments`, `/api/crm/appointments/[id]`, `/api/crm/appointments/availability`, and the proposed service, availability and transitions modules. Enforce the Section 5.3 contract in a transaction. Return typed conflict and replay results.
3. Migrate `CalendarPage`, `AppointmentDialog`, `CalendarDeepLinks`, `CalendarFilters`, `TimeGrid`, `MonthGrid`, `AppointmentList`, and `admin/appointments/page.tsx`. Extend the dialog with initial context and origin. Route creation, `handleReschedule`, status and bulk actions through valid transitions. Preserve historical viewing records through cancellation or archival. Align `columns.tsx` and `/api/dashboard/brief` status handling.
4. Migrate `/api/book-appointment`, widget appointment API, website chat and `chat-widget.tsx`, `createAppointmentFromDraft` in `src/lib/whatsapp/inbound.ts`, and voice's `apply_native_voice_action`. Remove implicit current-time booking. Keep WhatsApp previews and `storeDraft`, reject stale confirmations, and preserve session-level voice idempotency while creating a pending request. Verify embedded consumers before changing or retiring widget-specific routes.
5. Implement verified scoped portal access and migrate `/api/appointments/manage` under the same rules. Make appointment and reschedule notification links in `admin/notifications/page.tsx` and `src/components/notifications-bell.tsx` open the exact record at proposed `/admin/appointments?id=<appointment-id>`.
6. Dispatch outbox work after commit. Present booked, confirmation queued, accepted, failed, and uncertain states. Preserve retry safety, including early/out-of-order provider receipts where supported. Generalize scheduling in Phase 8.

**Exit:** Two simultaneous channels competing for a slot create one reservation. Retries return the original ID. Conflicting reschedules preserve the first time. Failed bookings emit no confirmation. Successful bookings survive notification failure. Voice requests require approval. WhatsApp returns to the correct thread. Use existing draft and voice tests plus proposed `booking-service.test.cjs`, `booking-concurrency.test.cjs`, `booking-channels.test.cjs`, and `appointment-portal.test.cjs`. Add schema, backfill, deploy shared operations, migrate callers, verify, enforce, then retire obsolete writes. Pause or revert compatible callers during rollback and keep command/outbox records.

### Phase 5 — Opportunities, requirements, consent, and tasks

1. Proposed `add_crm_opportunities_and_tasks.sql` adds the Section 5.4 models and consent history with tenant-scoped links and query indexes. Preserve legacy status and use guided activation or owner review instead of automatically promoting all leads.
2. In `admin/leads/{page,columns}.tsx` and `admin/whatsapp/contact-sidebar.tsx`, introduce proposed `OpportunityDrawer`, `RequirementsForm`, `NextActionEditor`, and `ClientTimeline`. Require owner and due action for activation, validate financial bounds, currency, dates and stages, and support pause, loss, reopening, and repeated intent.
3. Proposed `/api/crm/tasks`, `/api/crm/tasks/[id]`, `/api/crm/tasks/[id]/complete`, `/api/crm/opportunities`, and `/api/crm/opportunities/[id]` apply versioned create, complete, defer, reassign, cancel, pause, and reopen operations. Include manual call logging, due time in the selected timezone, and quick date choices.
4. Booking satisfies a related arrange-viewing task and creates preparation/outcome work in the same transaction. Cancellation offers recovery. Completion records outcome and follow-up. Check channel eligibility, explicit opt-outs and existing WhatsApp rules in manual communications. Phase 8 enables new automated outreach.

**Exit:** One client can have independent buy and sell intents. Active work always has an owned primary action. Concurrent completion records one result. Snooze and pause reappear when due. Manual workflow works without provider AI. Proposed tests are `crm-opportunities.test.cjs` and `crm-tasks.test.cjs`. On rollback, retain rows and hide new surfaces while preserving legacy lead status.

### Phase 6 — Today, search, and resumable Flow Mode

1. Extend `/api/dashboard/brief`, `admin/todays-brief.tsx` and `admin/page.tsx`. Proposed `/api/crm/work-queue`, `queue.ts`, `WorkQueue`, and `WorkItemCard` use Section 5.5 rules. Retain local-day boundaries, agent scope, pagination and clear partial failure. Replace the age proxy.
2. Extend `GlobalSearch`, `scoreCommand`, `searchCommands`, `useDeepLinkAction`, and WhatsApp's `?contact=` pattern. Proposed `/api/crm/search` searches scoped clients, listings, appointments and opportunities and distinguishes duplicate names. Contextual actions open the relevant record and restore prior filters and focus.
3. Add proposed `add_crm_working_drafts.sql`, `/api/crm/drafts`, and `/api/crm/drafts/[id]`. Preserve the in-memory composer map as a fast local cache. Move the ID allocation outside `submitMessage` for resumable sends and reuse `whatsapp_send_attempts`. Apply version-aware autosave and clear only the acknowledged draft version.
4. Add proposed `add_crm_flow_sessions.sql`, `/admin/flow-mode`, `/api/crm/flow-sessions`, `/api/crm/flow-sessions/[id]`, `FlowWorkspace`, `FlowContextPanel`, `FlowProgress`, and `FlowActionBar`. Extract reusable inbox views in small changes, preserving scroll, cursor and realtime behavior. Reuse the real thread and `AppointmentDialog`.
5. Implement Complete and next, Defer, Skip for this session, Previous, Pause, Resume, and End. Persist stable item keys and selected position. Revalidate versions, scope, and relevance. Restore drafts, origin focus and filters. Provide keyboard and responsive controls.

**Exit:** Today opens the exact thread, booking preserves it, reload restores the acknowledged draft and item, completion advances once, failed save keeps context, and reassignment revalidates access. Proposed tests are `flow-queue.test.cjs`, `flow-session.test.cjs`, `working-drafts.test.cjs` and a browser `flow-mode.spec.ts`. Hide the Flow Mode entry point if rollback is needed and keep the independently usable modules.

### Phase 7 — Mobile outcomes, reporting, and pilot rehearsal

1. Extend the appointment drawer with directions, call, message, quick note, reschedule, complete, no-show, outcome, and follow-up. Autosave outcome drafts. Verify on an actual mobile browser with interruptions and without microphone or AI.
2. Add end-of-day review for completed, deferred, unresolved, and tomorrow's work. Confirm dates and owners before bulk carryover.
3. Align `averageResponseMinutes` in `/api/dashboard/brief`, `admin/sales-agents/page.tsx`, `chat_assignments`, notifications, and drill-downs. First bot/automation acceptance is separate from first human reply to an open inquiry. Assignment response is the assigned user's first successful human reply during that assignment. Waiting means a relevant unresolved inquiry. Booking and viewing completion use persisted events, and overdue means incomplete past due. Use event timestamps and scope the underlying records.
4. Rehearse with an owner, two agents, viewer, same-name clients, both opportunity types, unassigned inquiry, send failure, concurrent booking, cancellation, and interrupted session. Measure the pilot metrics.

**Exit:** The complete pilot workflow succeeds on desktop and mobile with recovery, draft durability, and one action per logical submission. Optional surfaces and automatic notifications can be disabled independently during rollback.

### Phase 8 — Jobs, CRM recipes, and contextual AI

1. Generalize the booking dispatcher into the proposed `add_crm_scheduled_jobs.sql` and `src/lib/jobs/{worker,recipes}.ts`. Persist agency, type, resource, key, due time, attempt, lease, reason and state. Claim bounded batches with expiring leases. Reload authorization, state, consent, latest reply and channel eligibility at execution time. Mark stale work skipped. Retry eligible internal transient failures after 1, 5, 30, and 120 minutes before review. Reconcile uncertain external sends before another attempt.
2. Add recipes for unanswered inquiry, viewing reminder, no-show recovery, follow-up due, and paused opportunity review. Route a lead, prepare an approved introduction, send if allowed and enabled, then re-evaluate after 24 hours. Stop on reply or create one follow-up task. Expose queued, paused, skipped, completed, and failed states.
3. Use proposed `crm_ai_proposals` and `src/lib/ai/crm-proposals.ts`. Generate a validated field-level proposal with target version, supporting message or note, and approval state. Reuse provider and usage infrastructure. Accept individual fields, respect newer changes, enforce budgets, and cache by input and model version.
4. Reuse `AssistantWidget`, panel, access hook, and existing assistant docs. Begin with overdue follow-ups, today's viewings, authorized client summaries, drafts, and property matching queries as available. Later mutations preview their target and use the same guarded CRM operations.

**Exit:** Restart-safe retries create one effect. Replies, opt-outs and cancellation suppress outdated work. AI failures preserve manual operation. Disable individual recipes or suspend the worker for rollback while retaining history.

### Phase 9 — Matching, sharing, and acquisition

1. Use existing Listings and structured opportunity requirements for proposed `crm_property_matches`. Filter on availability, listing type, price/currency, location, bedrooms, property type and amenities. Separate mandatory and flexible criteria, explain missing data, and allow manual shortlist edits.
2. Proposed `crm_property_shares` records opportunity, listing and actual outbound message. Show a branded scoped collection. Recheck availability and publication before sharing through the existing composer/template path. Support an approved external listing reference for agencies without the built-in inventory if required.
3. Proposed `crm_properties` supports seller intake, comparable notes, and preparation before a listing exists. Link one property to multiple listing versions where needed.
4. Add branded capture and booking links, CSV mapping/preview, referral attribution and a signed provider intake adapter. Use import-batch and row IDs for retry-safe import and review ambiguous matches.

**Exit:** An agent qualifies, matches, shares and books against the same client/property context. Verify unavailable listings and replay behavior. Disable sharing or new sources individually while preserving import and shortlist history.

### Phase 10 — Representation and negotiation

1. Proposed `crm_agreements` stores opportunity, agreement type/state, signed/expiry dates, document reference and reviewer. Use configurable agency rules for required representation. Provide manual recording and integrate signing if warranted.
2. Proposed `crm_offers` and `crm_offer_versions` store opportunity, property, party/direction, amount/currency, terms, expiry and immutable revisions. Apply versioned transitions among draft, submitted, countered, accepted, declined, withdrawn and expired.
3. Compare competing seller offers. Require explicit authorized acceptance and the current version. Record one acceptance event on retry.

**Exit:** Both deal types retain negotiation and prior terms. Conflicting edits require review. Preserve offers and restrict further writes during rollback.

### Phase 11 — Transaction and retention

1. Proposed `crm_transactions`, `crm_milestones`, and `crm_transaction_documents` use same-agency links and private access. In one transaction, verify accepted offer, return any existing transaction, copy applicable agency milestones, assign coordinator, create deadline tasks, advance the opportunity and record activity. Require agency-confirmed dates.
2. Track milestone dependencies, owners, due dates, document access, reminders, completion and approved exceptions. Surface due work in Today and Flow Mode.
3. Record closing date and status, expected and received commission in currency, relevant split and payment details. Close the opportunity as won and enqueue its retention tasks once.
4. Use the Phase 8 worker for post-close tasks and applicable reminders. Cancelling the transaction stops pending reminders. Create a new opportunity for returning intent.

**Exit:** Duplicate offer handoff yields one transaction, repeated closing yields one retention schedule, and cancellation stops work. Preserve history during rollback and disable future job generation as needed.

### Phase 12 — Conditional integrations and shared hosting

| Workstream | Trigger and direction |
|---|---|
| Email | Repeated workflow exits for email. Add provider adapter and shared conversation representation. |
| SMS/calling | Verified regional channel demand. Integrate a suitable provider. |
| Google/Outlook calendars | Calendar is authoritative outside EstateCall. Establish event mapping, sync cursors and conflict policy. |
| MLS and portals | Customer has provider rights and meaningful volume. Add attributable feed and update behavior. |
| E-signing | Agreement volume justifies integration. Preserve provider envelope and callback state. |
| Marketing and social | Establish retention needs, then add audience/consent and external campaign or publishing delivery. |
| Branded agent pages | Extend the existing website when agents need individual acquisition. |
| Shared hosting | Revisit only when operating separate deployments is a material constraint. Specify explicit domain and tenant routing and an isolation migration/test plan first. |

Issue provider-specific handoffs after vendor, region, data rights, and commercial account are known. These integrations are outside the first pilot.

## 7. Pilot, rollout, and acceptance

The smallest paid pilot includes per-agency hosting, branding/invites, existing website intake and WhatsApp/Flows, canonical client records, thin buyer/seller opportunities, dated follow-ups, Today/Flow Mode, shared bookings, mobile outcomes, and basic reporting. Shared hosting, email and SMS inboxes, portal feeds, advanced duplicate management, full negotiations, autonomous qualification, general timed automation, general-purpose assistant, calendar sync, native apps, and advanced forecasting follow the pilot. Demonstrate the complete story with an interrupted session and a saved outcome, including manual operation with AI unavailable.

### Migration and rollback

Inventory and back up before applying changes. Add nullable columns and tables, deploy compatible readers and writers, backfill evidence-supported relationships, report ambiguity and inconsistency, validate and enforce constraints, switch authority, observe the pilot, then retire obsolete paths in a separate change. Keep original IDs, source snapshots, and assignment attribution. Preserve unmatched records and overlapping legacy bookings for review. Leave missing consent and ambiguous opportunities unpopulated. Use independent deployment flags for identity, shared booking, opportunities, queue, Flow Mode, automation, AI and customer self-management. Authorization remains server-enforced regardless of feature visibility.

### Acceptance matrix

| Scenario | Expected result |
|---|---|
| Duplicate inbound webhook | One message and one inquiry action. |
| Returning or same-name client | Exact permitted history. Conflicting identity is reviewed. |
| Human vs bot reply | Separate metrics. Uncertain sends reconcile existing attempt. Definite failures preserve draft. Closed window offers approved template. |
| Booking from WhatsApp | Exactly one linked appointment, correct thread restored. |
| Concurrent booking or duplicate submit | One reservation per contested resource, with replay returning its saved ID. |
| Reschedule conflict | Original booking stays intact. |
| Voice request and missing email config | Voice remains pending and the website reports accurate confirmation state. |
| No-show or cancellation | Status and follow-up opportunity remain visible. |
| Buyer and seller intent | Independent opportunities, requirements and next actions. |
| Defer or repeat completion | Work reappears at due time. Each logical completion creates one event. |
| Session interrupted or reassigned | Draft and position resume with current scope, ownership and state. |
| Viewer and second agency | Only authorized records and files are accessible. Viewer writes are denied. |
| AI unavailable | Manual workflow runs end to end. |
| Worker restart and opt-out | Durable work resumes safely and outdated outreach stops. |
| Offer acceptance and repeated closing | One transaction and one retention schedule. |

## 8. Decisions and working defaults

| Decision | Default and when to revisit |
|---|---|
| Pilot market | Market-neutral currency, timezone, language and requirements initially. Confirm the target market and representation practice before enabling market-specific gates. |
| Deployment and commercial model | Customer-owned per-agency deployment and database, one-time software license, separate operating costs. Validate managed hosting and support demand with pilots. |
| Primary communication | WhatsApp and existing website intake. Add channels when actual work requires them. |
| Calendar conflict resource and rules | Assigned human agent, 45 minutes, 15-minute intervals, configurable hours, optional listing exclusivity. Validate with pilot agencies. |
| Customer reschedule | Agent approval, original reservation preserved until successful approval. |
| Representation | Track status and enable mandatory restrictions only after an agency confirms its rules. |
| Outreach | Reviewed workflows and no new automatic marketing for the pilot. |
| Opportunity scope | Thin buyer/seller pipelines with dated next actions. |
| External inventory | Built-in listings for the pilot. Decide the external reference strategy before onboarding agencies that rely on other inventory. |

**Phase 4 checkpoint:** Schedule, Viewings, website/widget, WhatsApp, and optional native voice use the shared booking command. Booking and reschedule commits, command receipts, legacy reservations, customer-access scope, and confirmation outbox behavior were checked locally. Hosted state and providers require the [restored-staging rehearsal](docs/crm-booking.md). This phase made no hosted migration or deployment changes. Automatic booking-to-task transitions remain a separate Phase 5 follow-up.
