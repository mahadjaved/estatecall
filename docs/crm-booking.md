# Phase 4 booking rollout

Schedule, Viewings, the website, the widget, WhatsApp, and optional website voice use the same appointment command. Each command is scoped to the deployment and actor or channel identity. A successful retry returns the original viewing ID. Updates require the current booking version. A customer reschedule request holds the existing time until staff approve the new time. Voice creates a pending request that reserves no time.

Calendar ownership uses the human assignee. Website and widget bookings default to the agency owner. WhatsApp uses the eligible assigned agent when available. The default duration is 45 minutes and starts use 15-minute intervals in the supplied time zone. Adjacent intervals can share an endpoint. A legacy booking with no assignee blocks overlapping times across the agency until reviewed. To configure agency hours or listing exclusivity, set the agency's row in `crm_booking_settings`. Without a settings row, the calendar has no hours restriction and listings are shared.

## Existing EstateCall project

1. Record the live application revision, Supabase project ID, installed migration versions, and provider configuration. Back up the database and relevant Storage. Restore into a separate staging project. Point a separate staging app at that project and use staging sender credentials or suppress external dispatch. Confirm agency identity and verify representative appointment and client IDs against the source.
2. Verify the Phase 2 private-access migration, Phase 3 identity migrations, `repair_whatsapp_appointment_drafts.sql`, `add_whatsapp_delivery_receipts.sql`, and the independent Phase 5 migration from PR #88. Apply any missing prerequisites in the [deployment manifest](agency-deployment.md). For installed native voice, also verify `link_native_voice_crm_clients.sql`.
3. Apply `add_crm_booking_contract.sql` and `add_crm_booking_operations.sql` in that order. The first adds columns, command receipts, outbox, and access tokens and backfills legacy end times. The second installs the command and the reservation guard, which also protects writes during the application cutover. Compare appointment/client IDs, status, owner, and start time with the pre-upgrade snapshot. Inventory future overlaps and missing owners with the query below. Keep legacy rows and reconcile them with staff.
4. If native voice is installed, apply `link_native_voice_crm_booking.sql` before serving upgraded voice traffic. Deploy the Phase 4 app against the staging project and reload open staff and widget sessions. Verify each entry point, including exact legacy embed request and response shapes. The authenticated `/api/appointments/confirm` route preserves its historical staff completion behavior. Existing embeds can keep using `/api/widget/appointments` with an explicit time. Current forms supply a request ID. Legacy identical payloads without a key use a deterministic receipt.
5. Apply `add_crm_booking_constraints.sql` after the new callers are active. It validates the interval invariant, installs an exclusion constraint for new assigned bookings, and revokes browser-side appointment and reschedule writes. The guard protects newer writes against legacy overlaps without deleting or rewriting reservations. Verify that the old direct writers can no longer mutate either table.
6. Exercise the rehearsal checklist. After sign-off, schedule the same sequence for the existing EstateCall project with a fresh backup. Keep customer links disabled until the agency verifies the link delivery process.

```sql
SELECT business_id, id, scheduled_at, assigned_to, missing_owner, has_overlap
FROM public.crm_booking_legacy_review
WHERE missing_owner OR has_overlap
ORDER BY business_id, scheduled_at, id;
```

## Confirmation and customer access

The booking commit queues an internal notification and, when applicable, a customer confirmation. The notification opens `/admin/appointments?id=<appointment-id>`. The server attempts queued work after the commit. For queued work after a process restart, configure a server-side scheduler to call `POST /api/crm/appointments/dispatch` with `Authorization: Bearer <BOOKING_DISPATCH_SECRET>`. The worker only claims queued records once at a time. A claim that expires during an external send becomes uncertain and requires reconciliation before another attempt. Internal notifications use a deterministic ID and can be retried. Reviews should distinguish provider acceptance from final delivery. WhatsApp receipts can reconcile an early or out-of-order update. WhatsApp sends require an open service window, configured sender, and no service opt-out. Email uses `RESEND_API_KEY` and the verified sender in `BOOKING_EMAIL_FROM`.

Enable scoped links with `BOOKING_CUSTOMER_PORTAL=true` after rehearsal. An authorized agent can create a seven-day link or revoke all links for one viewing. Send it to the customer through a verified conversation or address. The opaque token is stored as a hash. The browser sends the token in the authorization header and the portal serves a single viewing's schedule and status. With the feature disabled or an expired or revoked link, customers contact the agent. Existing email-based lookup and anonymous mutations stay disabled.

## Rehearsal and rollback

- Book through Schedule, Viewings, the website embed, and WhatsApp. Race two channels for one assignee and slot, retry a saved command, and verify one reservation and one confirmation attempt. Test adjacent times, configured time zones, and multiple human assignees. Confirm a WhatsApp agent can close the booking dialog and resume the same conversation with focus returned to the booking action.
- Move a scheduled viewing into a taken slot and verify its original time and pending reschedule decision survive. Approve a free alternative and check that it retains the same ID. Repeat with a stale version and confirm the result is recoverable. Check an old WhatsApp confirmation against a replacement draft.
- Test a viewer, an assigned agent, and a second agency. Verify exact notification links, expired and revoked portal links, and a customer reschedule requiring agent approval. With optional voice enabled, verify explicit-time and session retries yield one pending request and produce no confirmation until approval.
- Test missing email configuration, an interrupted dispatcher, and provider acceptance and failure with staging credentials. Confirm none changes a committed booking. Check WhatsApp delivery receipts and service opt-outs using the configured sender.
- For rollback, disable customer self-service, stop the scheduled dispatcher, and pause booking writes at the application during the cutover. Keep the additive columns, reservation guard, appointment rows, command receipts, tokens and outbox. Resume from a compatible application revision that uses the shared command. Preserve uncertain attempts for reconciliation. Reverting application code alone to the pre-Phase 4 revision leaves legacy dashboard writers blocked by the final grants change.
- If an emergency rollback needs the old staff UI, keep public customer mutations disabled and use agent-assisted manual handling during the rollback. Under maintenance, a database owner can restore the pre-Phase 4 authenticated grants for the old UI with the statements below after verifying the Phase 2 policies are still in place. The reservation guard remains installed to protect slots. Keep legacy reschedule decisions paused because the old application updates the request and viewing separately. Disable optional native voice in its website settings until compatible application and RPC versions are restored. Reapply the final write revocations when Phase 4 returns.

```sql
GRANT INSERT, UPDATE, DELETE ON public.appointments TO authenticated;
GRANT UPDATE ON public.reschedule_requests TO authenticated;
```

The local database checks are in `tests/agency-deployment.test.cjs`. To run the two-connection test, use a fresh disposable PostgreSQL cluster on loopback, set `BOOKING_TEST_PG_PORT` and `BOOKING_TEST_PG_MODULE` to the port and absolute path of an installed `pg` package, then run `node --test --test-name-pattern='PostgreSQL concurrent' tests/agency-deployment.test.cjs`. The integration test initializes the empty `postgres` database with the Supabase-style fixture.

See [booking-to-task rollout](crm-opportunities.md#bookings-and-next-actions) for the separate Phase 5 migration and rollback.
