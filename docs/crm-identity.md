# CRM client identity and linked history

The canonical client remains the row in `leads`. WhatsApp `contacts` hold channel identities and conversation ownership. Client profile edits and assignment operations use the CRM functions. Existing client IDs, conversation IDs and lead statuses remain in use.

## Rollout

Back up the agency database and rehearse on a restored copy. Apply these files in order, after the Phase 2 migrations and before deploying the Phase 3 application.

1. `supabase/migrations/add_crm_client_identity.sql`
2. `supabase/migrations/add_crm_client_operations.sql`
3. `supabase/migrations/add_crm_client_timeline.sql`
4. `supabase/migrations/link_native_voice_crm_clients.sql` if the agency has native website voice. This requires the existing native voice schema and actions.

The backfill preserves valid existing WhatsApp client links and seeds their channel identities. It clears any inconsistent cross-agency contact link before enforcing the tenant constraint. Voice backfill uses the stored session and appointment references. Unlinked legacy appointments and website transcripts go to the owner's Identity reviews. Existing raw fields, messages and snapshots stay in place. A pre-Phase 3 application can run with the additive columns while the new operations are being staged, but its older intake behavior remains active until the application update.

For an isolated review after migration, use these counts to record linked and unresolved history before switching application traffic.

```sql
SELECT business_id, count(*) FILTER (WHERE lead_id IS NOT NULL) AS linked,
       count(*) FILTER (WHERE lead_id IS NULL) AS unlinked
FROM public.appointments GROUP BY business_id;

SELECT business_id, count(*) FILTER (WHERE lead_id IS NOT NULL) AS linked,
       count(*) FILTER (WHERE lead_id IS NULL) AS unlinked
FROM public.chat_logs GROUP BY business_id;

SELECT business_id, legacy_kind, status, count(*)
FROM public.crm_identity_reviews GROUP BY business_id, legacy_kind, status;
```

## Verify and operate

- Receive an inquiry on an existing linked WhatsApp thread. Confirm that reopening it shows the same client and that a retried event records one inquiry. Confirm that a phone-less WhatsApp identity receives a client link.
- In a separate website chat, provide an email that matches an existing client. The original client's profile should be unchanged. The owner can open **Clients → Identity reviews** and explicitly link that inquiry or keep it separate. Linked history appears under **Activity**, with the thread or transcript view available when permitted.
- Confirm cross-editor profile updates and email clearing. An outbound WhatsApp address remains the channel phone even after editing the client's display phone. An overlap in a profile edit creates a review and leaves the saved profile intact.
- An owner can attach legacy viewing or transcript history to an explicitly selected client. Linking a review moves the referenced history and keeps the original client record and its unrelated history. The queue supports resolving links and keeping records separate. Global client merge is a later operation.
- Changing an owner from Clients changes the relationship only. A WhatsApp transfer moves the chat and can also move its linked client when the assignee has Full Access to Clients. Existing bookings stay assigned to their own agents.
- Verify activity as an owner, an assigned agent, and a second agency. Viewings, messages and transcripts follow their existing module and row permissions.

If the feature must be rolled back, restore compatible application code and keep the identity tables, history and links for later recovery. The shared booking service, reservation checks and task flows belong to later phases.
