# EstateCall dashboard widget plan

**Decision** — Keep Today’s Brief and all four KPI cards exactly as they are. Replace everything below them with four views. The first row helps the admin run the next hour. The second row helps them assign work and review what the team is selling.

This is a design proposal. All names, counts and times below are illustrative. The priority order is a hypothesis to test with admins.

## The first screen

Imagine opening the CRM at 10:00. A buyer has been waiting 52 minutes for their assigned agent. The 10:30 viewing has a change request. Four qualified buyers have no owner. Six listings marked available are unpublished. Each statement has a visible route to the records behind it.

| Position | Left · 7 of 12 columns | Right · 5 of 12 columns |
| --- | --- | --- |
| Act now | **Awaiting agent reply** · 8 waiting · longest 52 min | **Next viewings** · 10:30 · change requested |
| Review today | **Buyer pipeline** · 4 of 12 qualified leads unassigned | **Available inventory** · 6 of 42 unpublished |

Keep the existing content width and spacing rhythm. Aim for 280–310 px per row at desktop size. Put the conclusion in the first 72 px of each panel so it remains visible when the fold cuts through the row. Use one column below 960 px of available content width, reading across each row before moving down. Keep that order in the DOM. No carousel or global date picker. Each panel states its own time window.

### Why replace the current widgets?

The [overview page](src/app/(dashboard)/admin/page.tsx) already has useful visual polish. Its lower section makes the reader infer what to do.

| Retire from the overview | Problem | Replacement |
| --- | --- | --- |
| Appointments peaks and Recent Appointments | The chart includes cancelled slots. Descending schedule order puts distant dates ahead of the next visit. | A time-ordered agenda with changes flagged |
| Chat Logs | The newest conversations can bury a buyer still waiting for a person. | Current handoffs sorted by wait |
| Traffic Sources | Lifetime source volume says little about who can move a sale forward today. | Open buyers by stage and ownership |
| Market Share and Listings | The chart uses the latest ten listings. Its labels also mix in leads and agents. There is no market denominator. | Publication gaps across the full available inventory |

Remove these from the page only. Keep the underlying records, modules and reusable chart components.

## 1. Awaiting agent reply

**Decision** — Which conversation should I open or reassign first?

**8 waiting · longest 52 min**  
Since handoff to the current agent

| Under 15 min | 15 to under 30 min | 30 min or more |
| ---: | ---: | ---: |
| 3 | 2 | 3 |

| Contact | Assigned agent | Waiting |
| --- | --- | ---: |
| Sana K. | Ali | 52 min |
| Faraz M. | Ali | 41 min |
| Noor A. | Iqra | 34 min |

**Look.** A broad horizontal band spans the card. Its three proportional sections run from cool blue through amber to vermilion. Print each duration label and count under the band in fixed columns so even a single long wait is legible. Below, align the three oldest conversations with right-aligned, tabular timers. The longest wait gets the strongest emphasis. These are initial display bands, not promised response times. Count elapsed time overnight and label it as such.

**Calculation.** Start with the latest assignment per business and contact by assigned_at, breaking ties by ID. Only then check that it matches the contact’s current assigned_to, the contact is open or pending, and both closed_at and responded_at are null. Never revive an old assignment when the newest has a reply. Use now minus assigned_at. The [assignment migration](supabase/migrations/zz_granular_permissions_and_sales_agents.sql) records the assigned agent’s first reply. A bot reply or a read receipt cannot clear the queue. This measures the first reply after handoff only. Do not label it “all unanswered messages.”

**Action.** Open [WhatsApp](src/app/(dashboard)/admin/whatsapp/page.tsx) at `/admin/whatsapp?contact=<id>`. Selecting a band opens a paginated, filtered list in a side sheet. “View all 8” opens the entire queue. Leave reassignment in WhatsApp. If clear, show “No assigned chats awaiting a first reply.” If handoffs have never been used, explain when this queue will populate.

## 2. Next viewings

**Decision** — Which visit is next, and does someone need to resolve a change before it starts?

**10:30 · in 30 min**  
3 remaining today · 1 change requested

| Time | Buyer | Status |
| --- | --- | --- |
| 10:30 | Hira S. | Change requested |
| 12:00 | Omar K. | Confirmed |
| 15:45 | Zain A. | Scheduled |

**Look.** Use a slim vertical timeline with the next time in large type. Give confirmed visits a solid dot, scheduled visits an outline, and requests an amber calendar icon plus text. Put the salesperson under the buyer’s name, including “Unassigned” where appropriate. Keep equal row spacing so a six-hour gap cannot push a visit out of sight.

**Calculation.** Use appointments scheduled from now until the next local midnight, ascending by scheduled_at then ID. Include scheduled and confirmed, as in [Today’s Brief](src/app/api/dashboard/brief/route.ts). Flag a visit once if any linked reschedule_requests row is pending. Keep the original slot until approval. Count distinct affected visits. If the first affected visit is outside the first three, keep a prominent link to it next to the total. Exclude pending bookings, cancellations, no-shows and completions. The remaining count can be smaller than the Brief’s whole-day count.

**Action.** Open `/admin/appointments?id=<id>` using the [existing appointment detail flow](src/app/(dashboard)/admin/appointments/page.tsx). Link the change count to the pending requests section, adding a scroll target and matching date filter. Keep approval in that screen. After the final visit, show “No more viewings today” and the next live date and time within seven days, if any.

## 3. Buyer pipeline

**Decision** — Where are buyers without a salesperson, especially those already qualified?

**4 of 12 qualified buyers unassigned**  
Open leads now

| Stage | Assigned | Unassigned | Total |
| --- | ---: | ---: | ---: |
| Qualified | 8 | 4 | 12 |
| Contacted | 19 | 2 | 21 |
| Active | 9 | 0 | 9 |
| New | 14 | 6 | 20 |

**Look.** Render four horizontal bars on a shared zero-based scale ending at the largest stage total. Use a calm indigo fill for assigned and a hatched amber tail for unassigned. Keep stage labels left and totals plus unassigned counts aligned right. A short bar with a large amber tail should stand out. Use a fixed stage order, with qualified first. These are current statuses. A tapered funnel would imply progression the data cannot establish.

**Calculation.** Group visible leads by status and whether assigned_to is null. Follow the [Clients table](src/app/(dashboard)/admin/leads/columns.tsx), which includes active even though the shared Lead type omits it. Exclude converted and lost. Count lead records, with no assumption that a converted record represents a paid sale. If all qualified leads have owners, headline the total unassigned across open stages. If none, say “All 62 open leads assigned.” Use “No open leads” for an empty book.

**Action.** The amber segment opens that stage’s unassigned leads, oldest created first. The stage label opens the full stage. Add URL filters to [Clients](src/app/(dashboard)/admin/leads/page.tsx), for example `/admin/leads?status=qualified&assignment=unassigned`, with visible removable chips. Reuse its assignment control. For assignment-scoped staff, show only their stage totals and use “Your open leads” without an organization-wide ownership claim.

## 4. Available inventory

**Decision** — Which available units are unpublished, and where should the admin check for intentional holds or missing publication?

**6 of 42 available listings unpublished**  
4 for sale · 2 for rent unpublished

| Inventory | Published | Unpublished | Available |
| --- | ---: | ---: | ---: |
| For sale | 26 | 4 | 30 |
| For rent | 10 | 2 | 12 |

**Look.** Use two labeled strips of unit-sized tiles, like a building elevation. Each tile represents one listing. Group published teal tiles first and outlined, diagonally marked unpublished tiles last. Keep exact counts alongside each label. Above 60 listings or when tiles would shrink below 8 px, switch both strips to proportional stacked bars with a common count scale. The strips are selectable as groups. Avoid tiny individual tap targets.

**Calculation.** Match the Available Listings KPI’s status = available predicate within the viewer’s scope. Split by listing_type and is_active using the Brief’s publication convention. Keep null or unknown values separately labeled so totals reconcile. Exclude inactive-status, sold, rented and pending records. Publication is independent of AI visibility. Do not infer a project, actual website impressions, time on market or lost revenue from these fields.

**Action.** Selecting “4 unpublished” opens [Listings](src/app/(dashboard)/admin/listings/page.tsx) with new filters `/admin/listings?status=available&type=for_sale&published=false`. Show titles and allow existing record-level review. Never auto-publish. If all available listings are published, say “All 42 available listings published.” If empty, link to inventory management.

## Visual and interaction rules

- Use the current dashboard font, compact-mode spacing, rounded surfaces and theme tokens. Set headlines at 24–28 px with tabular figures, titles at 16 px and supporting text at 13–14 px. Reserve warm colors for records worth reviewing. Keep borders quiet and skip decorative legends, glow and continuous animation.
- Use native text with CSS grid, segmented bars and simple SVG patterns. Every chart must answer its question without hover. Pair color with labels, texture or icons. Provide keyboard-accessible links, visible focus, a text equivalent for each group and 44 px touch targets. Respect reduced motion, dark mode and monochrome themes.
- Link each headline to the subset it describes and label broader “View all” links with their full counts. Keep the selected filters visible and preserve them on back navigation. Never put phone numbers or names in URLs. At narrow widths stack metadata under names and keep counts visible.

## Implementation sequence

1. **Confirm data and access.** Check deployed status values, assignment trigger behavior and publication semantics against representative records. Align dashboard types with operational tables. Test owner, restricted staff and missing-module access. Keep the existing Brief, KPI calculations, deltas and links unchanged.
2. **Add a read-only endpoint.** Model `GET /api/dashboard/widgets` on the Brief route. Require overview view access and derive business and user from the session. Enforce clients, viewings, listings and WhatsApp permissions independently, including sales_agents access for assignment history where required. Apply business predicates on every join and the Brief’s assigned-only restriction for non-owners. Verify current contact access before returning any handoff. Omit inaccessible panels and reflow the grid.
3. **Aggregate before limiting.** Use database grouping or scoped SQL functions for exact totals across all rows, including datasets beyond Supabase’s default page size. Limit previews to three only after counting. Return one as-of timestamp, per-panel counts, breakdowns, minimal row fields and authorized IDs. No chat bodies, full listing objects or unrestricted client histories. Use indexed lookups for latest assignment and pending requests. Inspect query plans before adding indexes.
4. **Keep time consistent.** Validate the viewer’s time zone, compute local day boundaries with daylight saving support and share one server clock per response. Refresh on focus, after relevant changes and every 60 seconds while visible. Recompute at local midnight. Use private uncached responses, cancel stale requests on business switch and immediately clear the prior tenant’s data.
5. **Wire destinations first.** Implement the proposed URL filters, pending-request anchor and wait-list sheet. Reuse the same predicates for counts and detail lists. Keep mutations and permission checks in existing modules. Build four small components under `src/app/(dashboard)/admin/` and mount them after the KPI grid. Remove obsolete chart-range state, lower-widget queries, imports and loading placeholders from the page. Keep shared dependencies used elsewhere.
6. **Fail independently.** Use height-matched skeletons on first load. On partial failure, keep successful cards interactive and show a local retry. Mark retained data with its last update time. Never display a failed query as zero.

## Acceptance checks

- At 1440, 1024 and 390 px, the first actionable record and its reason are readable without hover. Verify keyboard navigation, 200% zoom, dark and compact modes, long names and large counts.
- A reassigned chat appears once. Bot replies do not clear it. A successful assigned-agent reply does. Test the exact 15- and 30-minute boundaries and overnight waits.
- Check midnight, past visits, identical start times, duplicate change requests and a change on the fourth visit. Confirm the next scheduled visit opens correctly.
- Verify all four open lead statuses, unassigned filters and totals against the destination lists. Check more than 1,000 rows, unpublished available listings, hidden modules, cross-business IDs and stale responses after switching accounts.
- Run the repository’s type check and lint scripts plus focused query and navigation tests. Compare the Brief and top cards before and after with fixed fixtures.
- Give a reviewer five seconds with the sample dashboard, then ask who has waited longest, which visit needs a decision, how many qualified buyers lack an owner and how many sale listings are unpublished. They should answer **Sana K., 10:30, four and four**, then reach each matching record or list in one click. If a chart needs explanation, simplify it before release.
