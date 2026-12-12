# Today and Flow Mode rollout

Apply the Phase 6 migrations to the existing agency Supabase project after the booking migrations, using the order in [Agency deployment and handover](agency-deployment.md). Rehearse on staging first.

1. `add_crm_flow_sessions.sql` adds the ranked work queue, record search, personal pins, and the resumable session command.
2. `add_crm_working_drafts.sql` adds versioned personal WhatsApp drafts. It depends on the permission helper in the first migration.
3. Deploy the app after both migrations. Database access uses the existing service role and scope checks. No new environment variables are needed.

Today uses the browser's local day. Older unresolved follow-ups and viewing outcomes can still appear. Pinned items lead the queue for the agent who pinned them. A Flow Mode session snapshots up to 100 ordered items and keeps its original day window. Today continues to refresh independently. Agents can end a session and start a new one if their priorities change. Completing or deferring a follow-up runs the existing CRM task command and moves the session in the same transaction. For other items, use the linked record to perform the action and return to Flow Mode. Items that have left the live queue can be skipped.

The standard WhatsApp composer saves text, uploaded media references, and reply context. When a send is pending, the draft holds its original request ID. On return, the composer checks the existing send-attempt record before retrying. Pending requests with uncertain delivery stay available for review. Uploaded media use the existing WhatsApp storage permissions. Approved template and interactive-message forms retain their existing send workflow.

## Staging checks

- As a sales agent, open an assigned thread from Today, type a draft, book through the existing dialog, and return to Flow Mode. Reload and confirm the same session item and draft are restored.
- Open the same draft in two tabs. Check that the older version cannot overwrite the newer save. Use a staging WhatsApp recipient to check the pending-send recovery path.
- Complete and defer tasks through Flow Mode. Reassign a queued record and confirm the previous assignee loses access after refresh.
- Search for same-name clients and open an exact client, listing, viewing, and opportunity. Check both Viewings and Schedule permissions. Repeat on a narrow viewport and with keyboard navigation.
- Confirm brief totals show a partial-data message and the queue shows a retry action when a source is unavailable.

If app rollback is required, revert the Phase 6 deployment and retain the additive tables. Review saved sessions and draft content before any data cleanup. Automatic booking-to-task transitions remain a separate integration follow-up.
