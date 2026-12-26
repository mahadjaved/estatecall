# Native website voice

The customer calling icon sits beside the existing website chat icon. It opens a phone-style panel and starts live browser audio, microphone controls, elapsed time, audio-reactive visual feedback, transcripts and hang-up. It does not dial telephone numbers. The CRM contains configuration and conversation history, not a dialer.

The audio service in `services/voice` runs as part of your own deployment. It uses WebRTC, Silero voice detection, turn detection, streaming speech recognition / synthesis, interruptions, silence and duration limits. The source attribution is retained in `third_party`; no upstream account, hosted API or widget is used.

## Shared behavior

Every language-model turn calls EstateCall's own authenticated gateway. The gateway resolves the business's current shared AI configuration, agent persona, listing context and knowledge retrieval. Google, OpenAI and Anthropic work through the shared provider adapter. Voice overrides take precedence only for fields explicitly set; resetting them restores inheritance. Speech recognition, synthesis and voice are voice-specific settings.

The visitor's recent text conversation is included when starting audio. Voice transcripts are appended to that browser's text conversation when the call ends. WhatsApp uses the same shared AI and knowledge resolver. Anonymous browser visitors cannot retrieve private WhatsApp history by supplying someone else's phone number. Cross-device identity linking is not implemented.

During the conversation the assistant can save contact details and a viewing request in the existing CRM. It must ask for a name and email/phone first, read back the requested date/time/time zone and obtain confirmation before creating a viewing request. A viewing request is not proof of agent availability. A session can create one contact and one viewing request; repeated tool calls do not create duplicate appointments. Voice never edits an existing customer's record merely because an anonymous visitor claimed their email.

## Deploy

1. Apply the [core database setup](setup.md#2-initialize-supabase) first. Then apply `add_native_website_voice.sql`, `add_native_website_voice_actions.sql`, `link_native_voice_crm_clients.sql`, and `link_native_voice_crm_booking.sql` in that order from `supabase/migrations/`, using a database owner. Existing connector tables are left intact for historical data, but their routes and UI are removed. New voice settings start disabled.
2. Generate a secret with `openssl rand -hex 32`. Set the same `VOICE_SERVICE_SECRET` in Next.js and the audio service. Set `VOICE_CRM_URL` to the CRM origin reachable by the audio service. Set `VOICE_RUNTIME_URL` in Next.js to the audio service's private HTTP(S) origin. These are deployment variables, never browser variables.
3. Copy `.env.voice.example` to `.env.voice` and fill its settings. From the repository root run `docker compose -f compose.voice.yml up --build -d`. The supplied Linux configuration uses host networking for media and binds HTTP to `127.0.0.1:8080`. Next.js must run on that host or reach it through your private reverse proxy. For a separately hosted Next.js app, expose this HTTP endpoint only through an authenticated HTTPS private service endpoint; the shared bearer secret is still required.
4. Configure ICE. Local same-host testing can use `VOICE_ICE_SERVERS=[]`. Internet deployments need STUN and a reachable TURN relay for restrictive NATs/firewalls. Supply standard JSON `RTCIceServer` entries, for example `[{"urls":"stun:stun.example.com:3478"},{"urls":["turn:turn.example.com:3478?transport=udp","turns:turn.example.com:5349?transport=tcp"],"username":"short-lived-user","credential":"short-lived-password"}]`. Use your own relay. Relay credentials are necessarily shared with browsers; never reuse a provider API key as a TURN credential. Rotate them or supply short-lived credentials operationally. Allow the media UDP traffic your host/relay needs. A serverless function cannot host this long-lived WebRTC service.
5. In **AI Agents → Voice**, save recognition and synthesis provider keys. OpenAI may inherit the shared OpenAI key; operators may also configure speech-provider environment keys in Next.js. Save a provider change before opening its voice picker, preview a voice, select it and save again. Enable shared AI and then enable website calls.
6. Serve the site over HTTPS. Embedded iframes require `allow="microphone"`; the bundled embed script and snippets include it. The parent site's Permissions-Policy must allow microphone access for the CRM iframe origin.

Use one Uvicorn worker per service instance: peer connections are in process memory. Scaling requires sticky routing for each session; do not put a randomly balanced multi-worker service behind the internal URL. The default cap is 20 simultaneous sessions per runtime in addition to each business's atomic database limits.

The image installs its pinned dependencies and NLTK tokenizer data at build time. `constraints.txt` records the tested Python 3.12 dependency versions. The container includes required source notices. Provider keys remain in server-side configuration and memory; they are not returned to visitors or written to the transcript outbox.

## Transcripts and operation

Transcripts appear in the Voice settings history. Final events are durably queued in `/data/voice-outbox.sqlite` and retried until the CRM accepts them. In-progress snapshots recover as interrupted sessions after a service restart. Keep the `voice-data` volume persistent. No audio recording is stored. Protect the volume and database as customer data and apply your business's retention policy to `native_voice_sessions` and the outbox backups.

Call starts are limited atomically per business, per visitor ID and per UTC day. The visitor ID is browser-controlled; the business-wide daily/concurrency caps remain the authoritative spend limits. Apply infrastructure request-rate limits to `/api/voice/sessions` for public deployments. Closing the page stops the microphone and sends a best-effort cancellation; the worker's connection timeout, silence timeout and maximum duration handle lost tabs and networks.

Changing shared AI settings affects the next turn. Speech provider settings are captured when a call begins. Disabling shared AI prevents subsequent language-model turns and CRM actions.

## Verification

```
npm run type-check
npm run build
npm run test:voice
npm run test:whatsapp-drafts
python -m venv services/voice/.venv
services/voice/.venv/bin/pip install -c services/voice/constraints.txt -r services/voice/requirements-dev.txt
PYTHONPATH=services/voice services/voice/.venv/bin/pytest -q services/voice/tests
```

The WebRTC integration test negotiates real local audio and checks transcript delivery and teardown, replacing only cloud synthesis with a deterministic tone. Provider constructors, runtime authentication, durable retries, SQL limits, tenant isolation and CRM action idempotency are tested without live credentials. Production speech quality, real provider billing/limits, internet TURN reachability and microphone permissions on target devices require a deployment smoke test with your credentials.

This implements the website voice path and its CRM controls. It does not claim parity with the upstream telephony campaign manager, billing system or full visual workflow editor.
