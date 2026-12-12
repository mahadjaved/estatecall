# Agency deployment and handover

EstateCall pilots run one agency per app deployment and Supabase project. Use the same code revision across agencies and separate their database, Auth configuration, Storage, and provider accounts. Keep public and private settings separate. A public website slug identifies the deployed agency and grants no staff or customer permissions.

## Fresh project

Use the Supabase SQL editor or the documented PostgreSQL connection to apply these files in order. The entries below are relative to `supabase/`. Record each successful file and its Git revision in the agency deployment log. The historical filenames do not form a timestamped migration sequence. Stop on an error and reconcile the applied state before continuing.

<!-- fresh-migrations:start -->
```text
schema.sql
migrations/add_listings.sql
migrations/add_websites.sql
migrations/add_website_luxury_fields.sql
migrations/add_chat_logs.sql
migrations/add_tickets.sql
migrations/add_reschedule_notifications.sql
migrations/fix_appointments_and_notifications.sql
migrations/add_appointments_timezone.sql
migrations/rebuild_whatsapp.sql
migrations/add_ai_suite.sql
migrations/add_team_access.sql
migrations/platform_homepage_and_crm.sql
migrations/fix_businesses_rls_recursion.sql
migrations/agent_enhancements.sql
migrations/add_agent_id_to_knowledge.sql
migrations/add_website_knowledge_import.sql
migrations/extend_ai_usage_modes_for_website_import.sql
migrations/add_flows.sql
migrations/root_domain_website.sql
migrations/add_contact_tags.sql
migrations/add_listings_ai_visibility.sql
migrations/add_default_currency.sql
migrations/add_listing_photos_bucket.sql
migrations/add_avatars_bucket.sql
migrations/add_chat_media_bucket.sql
migrations/add_whatsapp_notification_type.sql
migrations/add_whatsapp_appointment_drafts.sql
migrations/repair_whatsapp_appointment_drafts.sql
migrations/white_label_cleanup.sql
migrations/zz_granular_permissions_and_sales_agents.sql
migrations/zz_appointments_rls_and_contact_fields_fix.sql
migrations/add_dashboard_sticky_sidebar.sql
migrations/add_dashboard_font_preference.sql
migrations/add_dashboard_dock_mode.sql
migrations/add_dashboard_compact_mode.sql
migrations/add_lead_custom_values.sql
migrations/add_widget_settings.sql
migrations/add_whatsapp_contact_identity.sql
migrations/add_whatsapp_delivery_receipts.sql
migrations/add_whatsapp_history_index.sql
migrations/add_whatsapp_inbox_presence.sql
migrations/fix_contacts_replica_identity.sql
migrations/add_whatsapp_inbox_queues.sql
migrations/add_whatsapp_interactive_content.sql
migrations/add_whatsapp_private_media.sql
migrations/add_whatsapp_reactions.sql
migrations/add_whatsapp_reply_context.sql
migrations/add_whatsapp_send_attempts.sql
migrations/add_public_chat_session_key.sql
migrations/zz_private_crm_public_access.sql
migrations/add_crm_client_identity.sql
migrations/add_crm_client_operations.sql
migrations/add_crm_client_timeline.sql
migrations/add_crm_opportunities_and_tasks.sql
migrations/add_crm_booking_contract.sql
migrations/add_crm_booking_operations.sql
migrations/add_crm_booking_constraints.sql
migrations/zzz_dashboard_widgets.sql
```
<!-- fresh-migrations:end -->

Optional website voice uses `add_native_website_voice.sql` and then `add_native_website_voice_actions.sql` then `link_native_voice_crm_clients.sql` and `link_native_voice_crm_booking.sql`. Follow [native website voice](native-website-voice.md) for runtime config and verification. The WhatsApp schema is installed even for agencies that connect their number later because dashboard permissions and Flows depend on its tables. Follow [WhatsApp setup](whatsapp-setup.md) for credentials, webhook subscription and channel verification.

Historical `add_contacts_messages.sql`, `add_whatsapp_integration.sql`, and `fix_whatsapp_missing_columns.sql` are superseded by the rebuild on a clean database. Skip `fix_whatsapp_webhook_verification.sql` and `fix_leads_rls_for_chat.sql`. The current routes use a server credential. `check_flows_schema.sql` is a read-only diagnostic. `remove_flows_cron.sql` and `reconcile_flows_schema.sql` apply to older Flow schemas with scheduled state or missing structure. Inspect the diagnostic and follow the prerequisites in the applicable repair file. Fresh `add_flows.sql` already defines the current schema.

See [Phase 4 booking rollout](crm-booking.md) for the live upgrade sequence and rollback. Apply `supabase/migrations/zzz_dashboard_widgets.sql` before deploying the dashboard widgets to an existing database.

## Upgrade an existing deployment

1. Record the deployed application revision and the Supabase project. Check installed tables, columns, routines and policies against the deployment log. Snapshot database and object storage first. Rehearse the intended change against a restored copy with sample leads, appointments, memberships, history, and a WhatsApp contact.
2. Bring verified historical prerequisites forward in dependency order. Run `repair_whatsapp_appointment_drafts.sql` after `add_whatsapp_appointment_drafts.sql` on installations that missed the repair. Apply the Phase 2 contact replica identity fix before any outstanding WhatsApp inbox queues migration on PostgreSQL 18. Preserve existing records and report legacy schema differences separately.
3. Set `ESTATECALL_BUSINESS_ID` to the agency UUID and verify the expected slug. Deploy only with the correct `NEXT_PUBLIC_SUPABASE_URL`, anon key, and server-only `SUPABASE_SERVICE_ROLE_KEY`. A legacy deployment can omit the agency ID temporarily when the service-side lookup finds exactly one business. Empty, ambiguous, or inconsistent configuration fails closed.
4. Apply `fix_contacts_replica_identity.sql` if it was not already applied in step 2, then apply `add_public_chat_session_key.sql`. Existing transcripts retain their IDs and remain readable by authorized staff. New browser transcripts use a random session key.
5. Deploy the Phase 2 app. Verify the root website, embed bootstrap, text chat and transcript persistence, public booking, applicable WhatsApp and voice settings, invites, and manual viewing creation against the isolated agency. Refresh open website tabs to load the current transcript session format.
6. Apply `zz_private_crm_public_access.sql` after the compatible app is active. Repeat public and staff checks. Keep the final privacy migration after older permission or portal scripts in any future repair. Customer portal lookup and legacy customer appointment changes route visitors to their agent pending the verified Phase 4 portal. Staff viewing and ticket tools use existing permissions. New WhatsApp attachments use the private signed-URL flow. Historical chat-media object URLs stay readable for compatibility, with direct bucket listing and writes removed by the final migration. Verify any legacy links before planning a private-media migration.

If a public flow fails following the change, keep private tables restricted and correct the app or pause that public flow. Reverting to a pre-Phase 2 app would restore dependencies on direct anonymous access. A compatible rollout or forward fix keeps these routes service-backed.

## Provision and hand over

- Create the first owner in Supabase Auth and create a business row linked to that user's ID. Confirm the owner membership has been created by the trigger. Before provisioning more accounts, verify the owner can access the intended agency. Send team invites with the smallest suitable permissions.
- Set `NEXT_PUBLIC_APP_URL` to the agency's HTTPS origin and match Auth redirect allowlists. Verify DNS, HTTPS, branding and website publication, and the external embed where applicable.
- Keep hosting, DNS, Supabase, Meta/WhatsApp, email delivery and any voice/AI accounts under the agreed agency ownership. Set `WHATSAPP_BUSINESS_ID` to the same agency for deploy-wide credentials. Preserve `WHATSAPP_CREDENTIAL_KEY` for decrypting saved credentials through a restore. Keep secrets in server configuration and exchange them using the agency's approved secret transfer process.
- Exercise the owner, assigned agent, view-only member, and unassigned work views. Verify the assigned agent sees their own assigned client and viewing and the owner can access unassigned work. In the isolated test setup, verify a second agency stays outside the first agency's dashboard and public lookup scopes.
- Back up database/Auth data and Storage objects using the hosting and Supabase procedures appropriate to the account. Keep a versioned application/configuration inventory and secure copies of the required provider secrets. On an isolated restore, compare row and object counts, owners, listing and viewing links, and representative message/media references. Leave live outbound integrations disconnected in the restored copy.
- Give the owner the deployed revision, domain and account list, access roster, export and restore procedure, storage and database backup schedule, provider usage responsibilities, support boundary and upgrade steps. Record the date and result of the last restore exercise.

The repository fixture replays the ordered SQL in isolated PGlite with Supabase role, Auth, Storage and Realtime stand-ins. It checks row/policy behavior. Hosted invite email, domain configuration, provider callbacks, actual Storage objects, and backup/restore remain deployment checks.
