# EstateCall

EstateCall is a self-hosted real estate CRM for agencies. It brings property listings, client records, viewings, and customer conversations into one workspace. Run one EstateCall deployment and one Supabase project per agency.

## What you can do

- Manage clients, opportunities, tasks, and follow-up in the staff dashboard.
- Publish property listings and capture inquiries through an agency website or embedded chat widget.
- Schedule and manage viewings, track assignments, and share work with invited team members.
- Connect a WhatsApp Business number for a shared inbox, quick replies, and configurable automations.
- Configure AI assistants for website chat and WhatsApp, and add browser voice through the separate voice service.

## Get started

Follow the [setup guide](docs/setup.md) to create a Supabase project, initialize the database, and sign in as the first owner. The core CRM runs without connecting WhatsApp, AI, or voice providers.

```sh
git clone https://github.com/mahadjaved/estatecall.git
cd estatecall
npm ci
```

After completing the database and environment setup, run `npm run dev` and open [localhost:3000/login](http://localhost:3000/login).

## Documentation

| Guide | Covers |
| --- | --- |
| [Setup](docs/setup.md) | Local development, first owner, environment variables, and hosting |
| [Agency deployment and handover](docs/agency-deployment.md) | Existing deployments, migration history, backups, and handover |
| [WhatsApp](docs/whatsapp-setup.md) | Meta Cloud API credentials, webhooks, and the inbox |
| [AI assistants](docs/ai-agent.md) | Providers, knowledge, and chat behavior |
| [Website voice](docs/native-website-voice.md) | WebRTC voice service and runtime configuration |
| [Client identity](docs/crm-identity.md), [opportunities and tasks](docs/crm-opportunities.md), [booking](docs/crm-booking.md) | CRM behavior and upgrade notes |

## Development

The app uses Next.js, TypeScript, and Tailwind CSS, with Supabase for Postgres, Auth, Storage, and Realtime. The optional voice service uses Python and Pipecat.

| Path | Contents |
| --- | --- |
| `src/app/` | Pages and API routes |
| `src/components/` and `src/lib/` | UI components and application logic |
| `supabase/` | Base schema, ordered bootstrap, and historical migrations |
| `services/voice/` | Optional WebRTC runtime |
| `tests/` | Node.js regression tests, including isolated database fixtures |

Run `npm run lint`, `npm run type-check`, and `npm test` before opening a pull request. For bugs, include reproduction steps and remove credentials and customer information from logs or screenshots. [Open an issue](https://github.com/mahadjaved/estatecall/issues).

## Licensing

EstateCall's original code is released under the [MIT License](LICENSE). Bundled third-party code is covered by its respective terms in [Third-party notices](THIRD_PARTY_NOTICES.md), including the React Bits Strands component.
