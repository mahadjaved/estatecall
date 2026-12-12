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

### Bookings and next actions

A reserved viewing can finish its matching arrange-viewing action in the same transaction. Select the opportunity when booking for an existing client, or let EstateCall match a single active opportunity with an unambiguous arrange-viewing action for that canonical client. A pending voice request waits for approval. Consultations can be linked explicitly. Bookings can proceed independently of opportunity work when a match is unavailable.

Booking creates preparation work due 30 minutes before the appointment and outcome work due when it ends. The preparation action becomes primary if booking completed the previous primary action. Existing unrelated primary actions keep their priority. Successful rescheduling updates the same open actions. Completion records the viewing outcome and creates a follow-up. Cancellation and no-show create an action to recover the viewing. Follow-up and recovery are due within 24 hours. Agents can open the exact appointment from the action. Paused opportunities receive no new automatic actions.

After applying the Phase 4 booking migrations, apply `supabase/migrations/link_crm_booking_tasks.sql` to a restored staging copy. This migration adds the receipt trigger and task links. It leaves previously saved bookings and task history in place. Replaying an old booking receipt creates no tasks. A future command on an explicitly linked appointment can still advance its work. Existing Phase 4 migration files do not need to be rerun. After rehearsal, apply only the new migration to the existing EstateCall project and deploy the compatible application for the staff opportunity selector and task links.

To pause automatic transitions or roll back the application, keep the work tables, booking links, and history. A database owner can run the following statement. Reapplying the new migration reenables future transitions. While transitions are paused, use the manual opportunity actions for viewing work.

```sql
DROP TRIGGER IF EXISTS crm_booking_tasks_on_receipt ON public.crm_booking_commands;
```

For a work interface rollback, preserve the manual WhatsApp consent guard and legacy lead stages.

## Staging checks

1. Create independent buyer and seller opportunities under a single client, then set different requirements and due dates. Verify the legacy client status stays unchanged.
2. Complete a call with an outcome and a replacement primary task. Retry with the same request ID and confirm there is one completion. Confirm stale task edits fail rather than replacing newer work.
3. Pause the seller opportunity, verify its review date, then resume with a new primary action. Close it as lost and start another seller opportunity.
4. Confirm an assigned agent can act and a view-only or out-of-agency user cannot mutate work. Reassign to an eligible owner and verify the active task assignee.
5. Record a WhatsApp service opt-out and verify a manual send stops before calling the provider. Record a marketing-only opt-out separately and verify an approved Utility template can still follow the existing send rules.
6. Book an opportunity-linked viewing, retry it, and verify the arrangement completes once. Confirm the due dates, owner, exact viewing link and one primary action. Try a conflicting reschedule and verify the booking and tasks keep their dates. Reschedule successfully and verify the same tasks move.
7. Complete one viewing, cancel another, and mark another no-show. Verify outcome history and the follow-up or recovery action. Try a client with two matching opportunities, a paused opportunity, and a pending voice request before approval.
