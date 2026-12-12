# CRM opportunities, next actions, and consent

Open a client in Clients, then choose **Opportunities & consent**. The same action appears in the linked WhatsApp sidebar for users with Clients access. Client stages remain independent of buyer and seller opportunities. Existing leads receive no automatically generated opportunities or consent.

## Work and access

- Create a buyer or seller opportunity with a title, owner, stage, and primary next action. Save separate requirements, budget and currency, timing, financing readiness, interest, and representation status on each opportunity.
- Manage the primary action and supporting actions. Starting or deferring updates the same action. Completing or cancelling the primary action on an active opportunity requires a replacement. Completion and its replacement, optional stage change, and activity event are written together. Call outcomes and notes can be recorded without placing a call through EstateCall.
- Due times store a UTC instant and an IANA timezone. Quick dates use the chosen timezone. The form prompts for a different time if a local clock time is skipped or repeated. Deferred actions show as overdue once due. A paused opportunity can carry a review date and shows Review due when it arrives. Today queue integration belongs to Phase 6.
- Pause with a reason, resume with a fresh primary action, or close as won or lost. Closing cancels outstanding actions and preserves history. Returning intent can start a new opportunity on the same client.
- Opportunities inherit access to the client. The agency owner can assign an eligible owner, and the opportunity owner can manage their own work with Full Access to Clients. Reassigning moves open opportunity actions. The new owner needs access to the same client. If necessary, assign the client to that agent first.
- Communication consent is recorded per channel and purpose with evidence, actor, and timestamp. Unknown is displayed separately from a recorded choice. In the manual WhatsApp dashboard, a service opt-out blocks sending. A marketing opt-out blocks marketing templates and templates whose category cannot be verified as Utility or Authentication. The existing WhatsApp service window still applies. Free-form inbox replies are treated as service messages. Existing automated flows and optional additional channel delivery are outside this change.

## Rollout and dependencies

Apply `supabase/migrations/add_crm_opportunities_and_tasks.sql` after Phase 3 and before deploying the application. The migration adds the work tables and server operations without changing legacy lead stages. Verify eligibility and consent on a restored or isolated agency before live use.

The shared booking service from Phase 4 is absent from the implementation baseline. Until it is available, record viewing follow-ups and outcomes manually under the opportunity. The remaining Phase 5 integration must let shared booking operations finish the arrange-viewing action, create preparation or outcome work, and record cancellation or completion within the same booking transaction. Keep the existing viewing write paths during this rollout.

For rollback, retain opportunities, task history and consent records. Preserve the manual WhatsApp consent guard if rolling back only the work interface. Existing bookings and lead stages remain usable.

## Staging checks

1. Create independent buyer and seller opportunities under a single client, then set different requirements and due dates. Verify the legacy client status stays unchanged.
2. Complete a call with an outcome and a replacement primary task. Retry with the same request ID and confirm there is one completion. Confirm stale task edits fail rather than replacing newer work.
3. Pause the seller opportunity, verify its review date, then resume with a new primary action. Close it as lost and start another seller opportunity.
4. Confirm an assigned agent can act and a view-only or out-of-agency user cannot mutate work. Reassign to an eligible owner and verify the active task assignee.
5. Record a WhatsApp service opt-out and verify a manual send stops before calling the provider. Record a marketing-only opt-out separately and verify an approved Utility template can still follow the existing send rules.
