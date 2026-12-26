# Set up EstateCall

This guide brings up a fresh CRM with one agency and one owner. For an existing installation, follow the [upgrade procedure](agency-deployment.md#upgrade-an-existing-deployment).

## 1. Install dependencies

Use Git, Node.js 24 LTS with npm, and a dedicated Supabase project. Install the PostgreSQL client `psql` if you want to apply the database files from your terminal.

```sh
git clone https://github.com/mahadjaved/estatecall.git
cd estatecall
npm ci
```

## 2. Initialize Supabase

In your project's **Integrations → Data API** settings, keep the Data API enabled with the `public` schema exposed. Enable **Default privileges for new entities** before applying the schema. The historical SQL relies on Supabase's default table privileges, and the ordered migrations install row-level policies and revoke access where needed. See [Supabase Data API setup](https://supabase.com/docs/guides/api/creating-routes).

Choose either method:

- **SQL Editor.** Open [`supabase/bootstrap.psql`](../supabase/bootstrap.psql) and run the contents of each referenced SQL file in order, beginning with `supabase/schema.sql`. Each `\ir` line names a file relative to `supabase/`.
- **Terminal.** Use the Supabase **Connect** panel for the direct or session-pooler host and database user. Download the project root certificate. Run the command from the repository root, replacing the host, user, and certificate path. Enter the database password when prompted. See [Supabase's psql instructions](https://supabase.com/docs/guides/database/psql).

```sh
psql -X -W "host=YOUR_DB_HOST port=5432 dbname=postgres user=YOUR_DB_USER sslmode=verify-full sslrootcert=/path/to/supabase-root.crt" -f supabase/bootstrap.psql
```

The bootstrap is for a fresh database. If a file fails, resolve the error and reconcile which files were applied before continuing. Keep the migration order and the final privacy changes in place.

## 3. Create the first owner

1. In **Supabase → Authentication → Users**, create an email/password user and confirm their email. Copy the user's UUID.
2. In the SQL Editor, replace the sample UUID in this statement and choose a name and a unique slug for your agency. Save the returned business ID for the next step.

   ```sql
   insert into public.businesses (user_id, name, slug)
   values ('00000000-0000-0000-0000-000000000000', 'Example Realty', 'example-realty')
   returning id;
   ```

The database creates the owner membership automatically. Invite teammates from the dashboard after signing in. Keep the Supabase email provider enabled and allow new email registrations if teammates need to create accounts through EstateCall invite links.

## 4. Configure the app

Copy `.env.example` to `.env.local` in the repository root. Use `cp .env.example .env.local` on macOS or Linux, or `Copy-Item .env.example .env.local` in PowerShell.

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase public client key, such as the project's legacy `anon` key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase server-only `service_role` key |
| `ESTATECALL_BUSINESS_ID` | Business UUID returned when you created the agency |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` locally or the public HTTPS origin on your host |

Set **Authentication → URL Configuration → Site URL** to the app origin and add its `/auth/callback` URL to **Redirect URLs**, for example `http://localhost:3000/auth/callback`. Add the equivalent HTTPS callback for each deployed origin you use. See [Supabase redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls).

Keep the service role key and provider credentials in server-side environment settings or your ignored local file.

## 5. Start and verify

```sh
npm run dev
```

1. Open [localhost:3000/login](http://localhost:3000/login) and sign in with the owner account. Confirm you land on `/admin` and see the expected business.
2. Create a sample client from **Clients** and a sample viewing from **Viewings**. Check that both are visible to the owner.
3. To use the public site, open **Website** in the dashboard, confirm it is published, and check `/` and `/listings` in a signed-out window.

If sign-in succeeds but the dashboard shows an access error, confirm the user UUID matches `businesses.user_id` and has an owner row in `public.business_members`. If a Data API request reports a missing relation or permission error, check the schema order, project URL, and Data API grants.

## 6. Deploy and connect integrations

Deploy the app to a Next.js-capable host, or build and start it on a Node.js server:

```sh
npm ci
npm run build
npm start
```

Set environment variables on the host before building, especially the `NEXT_PUBLIC_*` values. Update the Supabase Site URL and redirect allowlist for the public HTTPS origin. Repeat the owner sign-in and sample CRM checks on the deployment, and test invite emails if the team uses them.

| Optional feature | Configuration |
| --- | --- |
| Website chat and AI assistants | Configure a model provider in the dashboard or supply a server-side API key. See [AI assistants](ai-agent.md). |
| WhatsApp inbox and automations | Use a publicly reachable HTTPS callback at `/api/whatsapp/webhook`, configure Meta credentials, and verify inbound and outbound messages. See [WhatsApp setup](whatsapp-setup.md). |
| Viewing notifications and reminders | Configure Resend with `RESEND_API_KEY` and `BOOKING_EMAIL_FROM` for email delivery, or connect WhatsApp for messaging. See [booking operations](crm-booking.md). |
| Browser voice | Apply the optional voice migrations and deploy the Python/WebRTC service. See [website voice](native-website-voice.md). |

Use [agency deployment and handover](agency-deployment.md) for rollout checks, backup and restore, and upgrades.
