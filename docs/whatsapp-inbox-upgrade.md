# WhatsApp inbox upgrade

Based on EstateCall main `b64bd1cc04776d26d05424e884224404a6e246da`.
Reference: wacrm `98b5bd26e8feacacfd4b74ff58411acb8154d212` (MIT).

## Changes

- Two conversation-header controls at every screen size: contact details and a three-dot menu. Status, AI handoff/pause, agent transfer, clear-chat confirmation, search and back navigation live in the menu. Existing owner/assigned-agent/view-only permissions remain in force.
- Quoted text and attachment replies through Meta's existing `context.message_id` field. Inbound and AI replies retain their quote as well. Click a quote to jump to its original when it is loaded.
- Six quick reactions, replacement and removal. The shared business number has one reaction per message; separate CRM agents do not appear as separate WhatsApp senders. Customer reaction webhooks update the original bubble and do not create unread messages, reopen closed chats, trigger appointment confirmations, or invoke flows/AI.
- Structured previews for new appointment and flow button/list messages. These display what the customer received; agents cannot click a customer's reply button on their behalf. List previews expand to show their rows.
- Search within loaded history, load-older pagination, per-conversation in-memory text/attachment/reply drafts, safer handling of late responses after switching chats, and scroll behavior that respects reading position.
- Rounded bubbles, safe text formatting and HTTP(S) links, a prominent send button, light/dark styling, and accessible mobile contact details.

## Deploy

1. Apply `supabase/migrations/zz_whatsapp_message_features.sql` to the existing EstateCall database **before deploying the application**. It only adds nullable columns; it does not remove or rewrite existing data, permissions, or triggers. It is safe to run again.
2. Deploy the application. No new environment variables or dependencies are required.
3. With a test WhatsApp contact, verify text/media quoted replies, reaction add/remove in both directions, and a new appointment confirmation and flow list. Verify access with an assigned agent and a view-only account.

Historical button/list layouts and quote links were not stored previously, so they cannot be reconstructed reliably; old messages keep their text rendering. Drafts survive chat switches during the current page session, not a reload. Reactions are restricted to eligible messages less than 30 days old.

## Platform limits and validation boundary

This change does not offer editing or deleting delivered WhatsApp messages. The inspected wacrm inbox exposes reply/copy/reaction actions, and the Meta Cloud API documentation consulted does not expose a delivered-message edit endpoint. WhatsApp consumer-app editing is a separate capability. The existing clear-chat action still deletes the CRM transcript only.

References: [Meta message endpoints](https://www.postman.com/meta/whatsapp-business-platform/folder/13382743-ba8d099d-007e-4b52-b9f2-3cf3c60e4fbc), [Meta reaction constraints](https://www.postman.com/meta/whatsapp-business-platform/request/st3lkd6/send-reply-with-reaction-message).

Automated checks cover the actual Graph payloads, outbound persistence, reaction authorization/failure behavior, reaction webhook routing, additive migration reruns, and newest-first history pagination. Existing appointment-draft tests remain in place. Browser checks use the actual inbox component with sample API responses and cover the two-button header, quoted send, reactions/removal, draft isolation, search, interactive previews, dark mode and mobile details. No production credentials or customer messages were used; live Meta delivery and production database behavior still require the test-contact check above.

Review scope: the WhatsApp UI/API/storage pipeline and its flow, appointment, access-control and styling dependencies were inspected, with a focused comparison to wacrm's inbox implementation. This is not a claim that every source file in either repository was read or audited.
