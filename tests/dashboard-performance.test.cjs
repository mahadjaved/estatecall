const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const { PGlite } = require('@electric-sql/pglite')

const workspace = '10000000-0000-0000-0000-000000000001'
const otherWorkspace = '10000000-0000-0000-0000-000000000002'
const assignee = '20000000-0000-0000-0000-000000000001'
const otherAssignee = '20000000-0000-0000-0000-000000000002'
const contact = '30000000-0000-0000-0000-000000000001'
const otherContact = '30000000-0000-0000-0000-000000000002'

const migration = name => readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', name), 'utf8')

test('overview aggregates keep tenant RLS and count sources beyond the API row limit', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE TABLE agents (business_id uuid, created_at timestamptz);
    CREATE TABLE appointments (business_id uuid, created_at timestamptz, scheduled_at timestamptz);
    CREATE TABLE leads (business_id uuid, created_at timestamptz, source text);
    CREATE TABLE listings (business_id uuid, status text);

    INSERT INTO agents VALUES ('${workspace}', '2026-02-15'), ('${workspace}', '2026-01-05'),
      ('${workspace}', '2025-11-01'), ('${otherWorkspace}', '2026-02-15');
    INSERT INTO appointments VALUES ('${workspace}', '2026-02-10', '2026-03-02'),
      ('${workspace}', '2026-01-07', '2026-02-28'), ('${otherWorkspace}', '2026-02-10', '2026-03-02');
    INSERT INTO leads SELECT '${workspace}', '2026-03-01 05:00Z', 'Website' FROM generate_series(1, 1001);
    INSERT INTO leads VALUES ('${workspace}', '2026-02-28 05:00Z', NULL),
      ('${workspace}', '2026-02-27 05:00Z', ''), ('${otherWorkspace}', '2026-03-01 05:00Z', 'Private');
    INSERT INTO listings VALUES ('${workspace}', 'available'), ('${workspace}', 'sold'),
      ('${otherWorkspace}', 'available');
  `)
  for (const table of ['agents', 'appointments', 'leads', 'listings']) {
    await db.exec(`
      GRANT SELECT ON public.${table} TO authenticated;
      ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;
      CREATE POLICY workspace_read ON public.${table} FOR SELECT TO authenticated
      USING (business_id::text = current_setting('app.workspace', true));
    `)
  }
  await db.exec(migration('zz_dashboard_overview_metrics.sql'))

  const metrics = id => db.query(`
    SELECT dashboard_overview_metrics($1, '2026-03-01 12:00Z', '2026-02-01',
      '2026-01-01', '2026-03-01', '2026-03-02', '2026-02-28') AS metrics
  `, [id])
  await db.exec('SET ROLE anon')
  await assert.rejects(metrics(workspace), /permission denied/)
  await db.exec(`RESET ROLE; SET ROLE authenticated; SET app.workspace = '${workspace}';`)
  assert.deepEqual((await metrics(workspace)).rows[0].metrics, {
    stats: { totalAgents: 3, upcomingAppointments: 1, newLeadsToday: 1001, availableListings: 1 },
    deltas: { agents: 0, appointments: 0, newLeads: 1000, availableListings: null },
  })
  assert.deepEqual((await metrics(otherWorkspace)).rows[0].metrics.stats, {
    totalAgents: 0, upcomingAppointments: 0, newLeadsToday: 0, availableListings: 0,
  })
  const sources = await db.query('SELECT * FROM dashboard_lead_sources($1)', [workspace])
  assert.deepEqual(sources.rows.map(row => [row.name, Number(row.count)]), [['Website', 1001], ['Unknown', 2]])
  assert.deepEqual((await db.query('SELECT * FROM dashboard_lead_sources($1)', [otherWorkspace])).rows, [])
})

test('inbox batches are service-only, tenant-scoped and close assignments once', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid, raw_user_meta_data jsonb, email text);
    CREATE TABLE contacts (id uuid, business_id uuid, assigned_to uuid, status text, closed_at timestamptz,
      bot_status text, last_message_at timestamptz);
    CREATE TABLE chat_transfer_settings (business_id uuid PRIMARY KEY, inactivity_minutes integer);
    CREATE TABLE chat_assignments (business_id uuid, contact_id uuid, closed_at timestamptz);
    GRANT SELECT ON contacts, chat_transfer_settings, chat_assignments TO service_role;
    GRANT UPDATE ON contacts, chat_assignments TO service_role;
    INSERT INTO auth.users VALUES ('${assignee}', '{"full_name":"Assigned Agent"}', 'assigned@example.test'),
      ('${otherAssignee}', '{}', 'other@example.test');
    INSERT INTO contacts VALUES
      ('${contact}', '${workspace}', '${assignee}', 'open', NULL, 'active', now() - interval '30 min'),
      ('${otherContact}', '${otherWorkspace}', '${otherAssignee}', 'pending', NULL, 'paused', now() - interval '2 days');
    INSERT INTO chat_transfer_settings VALUES ('${workspace}', 15);
    INSERT INTO chat_assignments VALUES ('${workspace}', '${contact}', NULL), ('${otherWorkspace}', '${otherContact}', NULL);
  `)
  await db.exec(migration('zz_whatsapp_inbox_queries.sql'))
  const names = () => db.query('SELECT * FROM whatsapp_inbox_assignee_names($1, $2::uuid[])', [workspace, [assignee, otherAssignee]])
  const closeChats = () => db.query('SELECT whatsapp_close_inactive_chats($1) AS count', [workspace])
  await db.exec('SET ROLE authenticated')
  await assert.rejects(names(), /permission denied/)
  await assert.rejects(closeChats(), /permission denied/)
  await db.exec('RESET ROLE; SET ROLE service_role;')
  assert.deepEqual((await names()).rows, [{ user_id: assignee, full_name: 'Assigned Agent' }])
  assert.deepEqual((await closeChats()).rows, [{ count: 1 }])
  assert.deepEqual((await closeChats()).rows, [{ count: 0 }])
  assert.deepEqual((await db.query(`
    SELECT c.status, c.bot_status, c.closed_at = a.closed_at AS same_close_time
    FROM contacts c JOIN chat_assignments a ON a.contact_id = c.id
    WHERE c.id = $1
  `, [contact])).rows, [{ status: 'closed', bot_status: 'paused', same_close_time: true }])
  assert.deepEqual((await db.query('SELECT status, closed_at FROM contacts WHERE id = $1', [otherContact])).rows,
    [{ status: 'pending', closed_at: null }])
})

test('middleware verifies dashboard tokens and forwards refreshed cookies on redirects', async t => {
  const ts = require('typescript')
  const { NextRequest } = require('next/server')
  const { unstable_doesMiddlewareMatch } = require('next/experimental/testing/server')
  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY } = process.env
  t.after(() => {
    if (NEXT_PUBLIC_SUPABASE_URL === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL
    else process.env.NEXT_PUBLIC_SUPABASE_URL = NEXT_PUBLIC_SUPABASE_URL
    if (NEXT_PUBLIC_SUPABASE_ANON_KEY === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = NEXT_PUBLIC_SUPABASE_ANON_KEY
  })
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-key'

  function load(file, mocks) {
    const content = readFileSync(path.join(__dirname, '..', file), 'utf8')
    const { outputText } = ts.transpileModule(content, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ESNext },
    })
    const loaded = { exports: {} }
    new Function('require', 'module', 'exports', outputText)(specifier => mocks[specifier] ?? require(specifier), loaded, loaded.exports)
    return loaded.exports
  }

  let claimCalls = 0
  let authCalls = 0
  let verified = false
  const { updateSession } = load('src/lib/supabase/middleware.ts', {
    '@supabase/ssr': {
      createServerClient: (_url, _key, { cookies }) => ({
        auth: {
          getClaims: async () => {
            claimCalls += 1
            return verified
              ? { data: { claims: { sub: assignee } }, error: null }
              : { data: null, error: new Error('Expired') }
          },
          getUser: async () => {
            authCalls += 1
            cookies.setAll([{ name: 'sb-test-auth-token', value: 'refreshed', options: { path: '/', httpOnly: true } }])
            return { data: { user: { email_confirmed_at: verified ? '2026-03-01' : null } } }
          },
        },
      }),
    },
  })
  const { config } = load('src/middleware.ts', { '@/lib/supabase/middleware': { updateSession } })
  for (const url of ['/api/account/access', '/api/whatsapp/conversations', '/api/whatsapp/webhook']) {
    assert.equal(unstable_doesMiddlewareMatch({ config, url }), false)
  }
  assert.equal(unstable_doesMiddlewareMatch({ config, url: '/admin/leads' }), true)
  const request = pathname => new NextRequest('https://estatecall.example' + pathname)
  assert.equal((await updateSession(request('/admin'))).headers.get('location'), 'https://estatecall.example/login')
  assert.equal(authCalls, 0)
  assert.equal((await updateSession(request('/login?unverified=true'))).headers.get('location'), null)
  verified = true
  assert.equal((await updateSession(request('/admin/leads'))).headers.get('location'), null)
  assert.equal(claimCalls, 2)
  const signedIn = await updateSession(request('/login'))
  assert.equal(signedIn.headers.get('location'), 'https://estatecall.example/admin')
  assert.equal(signedIn.headers.get('cache-control'), 'private, no-store')
  assert.equal(signedIn.cookies.get('sb-test-auth-token')?.httpOnly, true)
})
