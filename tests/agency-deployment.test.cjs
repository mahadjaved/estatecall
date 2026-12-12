const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { test } = require('node:test')
const { PGlite } = require('@electric-sql/pglite')
const { uuid_ossp } = require('@electric-sql/pglite/contrib/uuid_ossp')
const { pgcrypto } = require('@electric-sql/pglite/contrib/pgcrypto')

const root = resolve(__dirname, '..')
const read = (path) => readFileSync(resolve(root, path), 'utf8')
const manifest = read('docs/agency-deployment.md')
  .split('<!-- fresh-migrations:start -->')[1].split('```text\n')[1].split('\n```')[0].split('\n')

async function replay(db, files) {
  for (const file of files) {
    try {
      await db.exec(read('supabase/' + file))
    } catch (error) {
      throw new Error(file + ': ' + error.message + (error.detail ? ' · ' + error.detail : ''))
    }
  }
}

async function createFixture() {
  const db = new PGlite({ extensions: { uuid_ossp, pgcrypto } })
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE SCHEMA storage;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
      $$ SELECT current_user::text $$;
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    CREATE TABLE storage.objects (id uuid DEFAULT gen_random_uuid(), bucket_id text, name text, owner uuid, owner_id text);
    CREATE FUNCTION storage.foldername(path text) RETURNS text[] LANGUAGE sql IMMUTABLE AS
      $$ SELECT string_to_array(path, '/') $$;
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE PUBLICATION supabase_realtime;
    GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
  `)
  return db
}

test('a fresh Supabase-style schema replays in the documented order', async (t) => {
  const db = await createFixture()
  t.after(() => db.close())
  await replay(db, manifest)
})

const ownerA = '70000000-0000-4000-8000-000000000001'
const ownerB = '70000000-0000-4000-8000-000000000002'
const agent = '70000000-0000-4000-8000-000000000003'
const viewer = '70000000-0000-4000-8000-000000000004'
const agencyA = '80000000-0000-4000-8000-000000000001'
const agencyB = '80000000-0000-4000-8000-000000000002'

async function seedAgencyRows(db) {
  await db.exec(`
    INSERT INTO auth.users (id) VALUES ('${ownerA}'), ('${ownerB}'), ('${agent}'), ('${viewer}');
    INSERT INTO businesses (id, user_id, name, slug) VALUES
      ('${agencyA}', '${ownerA}', 'Alpha Agency', 'alpha'),
      ('${agencyB}', '${ownerB}', 'Beta Agency', 'beta');
    INSERT INTO business_members (business_id, user_id, role, permissions) VALUES
      ('${agencyA}', '${agent}', 'agent', '{"clients":"full","viewings":"full"}'),
      ('${agencyA}', '${viewer}', 'agent', '{"clients":"view","viewings":"view"}');
    INSERT INTO leads (business_id, name, assigned_to, created_by) VALUES
      ('${agencyA}', 'A assigned', '${agent}', '${ownerA}'),
      ('${agencyA}', 'A owner', NULL, '${ownerA}'),
      ('${agencyB}', 'B client', NULL, '${ownerB}');
    INSERT INTO appointments (business_id, lead_name, scheduled_at, assigned_to, created_by) VALUES
      ('${agencyA}', 'A assigned', now(), '${agent}', '${ownerA}'),
      ('${agencyA}', 'A unassigned viewing', now(), NULL, '${ownerA}'),
      ('${agencyB}', 'B viewing', now(), NULL, '${ownerB}');
    INSERT INTO contacts (business_id, phone_number, name) VALUES ('${agencyA}', '15550000100', 'Fixture');
    INSERT INTO chat_logs (business_id, session_id, messages) VALUES
      ('${agencyA}', 'legacy-session', '[]'), ('${agencyA}', 'legacy-session', '[]');
  `)
}

async function asRole(db, role, userId, fn) {
  return db.transaction(async (tx) => {
    await tx.exec('SET LOCAL ROLE ' + role)
    await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [userId ?? ''])
    return fn(tx)
  })
}

test('Phase 2 upgrade preserves existing CRM rows and keeps private access scoped', async (t) => {
  const db = await createFixture()
  t.after(() => db.close())
  const prePhase2 = manifest.indexOf('migrations/add_public_chat_session_key.sql')
  assert.ok(prePhase2 > 0)
  await replay(db, manifest.slice(0, prePhase2))
  await seedAgencyRows(db)
  const snapshot = (database = db) => database.query(`
    SELECT
      (SELECT array_agg(id ORDER BY id) FROM leads) AS leads,
      (SELECT array_agg(id ORDER BY id) FROM appointments) AS appointments,
      (SELECT array_agg(id ORDER BY id) FROM business_members) AS members,
      (SELECT array_agg(id ORDER BY id) FROM contacts) AS contacts,
      (SELECT array_agg(id ORDER BY id) FROM chat_logs) AS chat_logs
  `)
  const before = await snapshot()
  await replay(db, manifest.slice(prePhase2))
  await replay(db, manifest.slice(prePhase2))
  assert.deepEqual((await snapshot()).rows, before.rows)
  const privateBucket = await db.query("SELECT public FROM storage.buckets WHERE id = 'whatsapp-private-media'")
  assert.deepEqual(privateBucket.rows, [{ public: false }])
  const legacyBucketPolicies = await db.query("SELECT policyname FROM pg_policies WHERE schemaname = 'storage' AND policyname LIKE 'chat-media %'")
  assert.deepEqual(legacyBucketPolicies.rows, [])
  const restored = new PGlite({ extensions: { uuid_ossp, pgcrypto }, loadDataDir: await db.dumpDataDir() })
  t.after(() => restored.close())
  assert.deepEqual((await snapshot(restored)).rows, before.rows)

  await asRole(db, 'anon', null, async (tx) => {
    for (const table of ['leads', 'appointments', 'reschedule_requests', 'chat_logs', 'notifications', 'tickets', 'ticket_messages', 'contacts', 'messages']) {
      const { rows } = await tx.query("SELECT has_table_privilege(current_user, $1, 'SELECT, INSERT, UPDATE') AS allowed", [table])
      assert.equal(rows[0].allowed, false, table)
    }
  })
  await asRole(db, 'authenticated', ownerA, async (tx) => {
    const result = await tx.query('SELECT name FROM leads ORDER BY name')
    assert.deepEqual(result.rows.map((row) => row.name), ['A assigned', 'A owner'])
    const { rows } = await tx.query('SELECT lead_name FROM appointments ORDER BY lead_name')
    assert.deepEqual(rows.map((row) => row.lead_name), ['A assigned', 'A unassigned viewing'])
  })
  await asRole(db, 'authenticated', agent, async (tx) => {
    const result = await tx.query('SELECT name FROM leads ORDER BY name')
    assert.deepEqual(result.rows.map((row) => row.name), ['A assigned'])
    const { rows } = await tx.query("UPDATE leads SET notes = 'Agent note' RETURNING name")
    assert.deepEqual(rows.map((row) => row.name), ['A assigned'])
    const viewings = await tx.query('SELECT DISTINCT business_id FROM appointments')
    assert.deepEqual(viewings.rows.map((row) => row.business_id), [agencyA])
  })
  await asRole(db, 'authenticated', viewer, async (tx) => {
    const { rows } = await tx.query('SELECT lead_name FROM appointments')
    assert.ok(rows.length > 0)
    const result = await tx.query("UPDATE appointments SET notes = 'No write' RETURNING id")
    assert.deepEqual(result.rows, [])
  })
  await asRole(db, 'service_role', null, async (tx) => {
    const { rows } = await tx.query(
      "INSERT INTO appointments (business_id, lead_name, scheduled_at) VALUES ($1, 'Public booking', now()) RETURNING business_id",
      [agencyA],
    )
    assert.deepEqual(rows, [{ business_id: agencyA }])
    const publicId = '90000000-0000-4000-8000-000000000001'
    for (const messages of ['[]', '[{"role":"user","parts":"hello"}]']) {
      await tx.query(`
        INSERT INTO chat_logs (business_id, session_id, public_session_id, messages)
        VALUES ($1, $2::text, $2::text::uuid, $3)
        ON CONFLICT (business_id, public_session_id) DO UPDATE SET messages = EXCLUDED.messages
      `, [agencyA, publicId, messages])
    }
    const logs = await tx.query('SELECT messages FROM chat_logs WHERE public_session_id = $1', [publicId])
    assert.deepEqual(logs.rows, [{ messages: [{ role: 'user', parts: 'hello' }] }])
  })
})

const ts = require('typescript')
function loadModule(path, stubs = {}) {
  const js = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', js)((name) => name in stubs ? stubs[name] : require(name), module, module.exports)
  return module.exports
}

const resolver = loadModule('src/lib/business/deployment-context.ts')
const agencies = [
  { id: agencyA, slug: 'alpha', name: 'Alpha Agency' },
  { id: agencyB, slug: 'beta', name: 'Beta Agency' },
]

function fakeDb(rows, { availabilityError = null } = {}) {
  const writes = []
  const from = (table) => {
    let id
    if (table === 'businesses') {
      const query = {
        select: () => query,
        eq: (_key, value) => { id = value; return query },
        limit: async (n) => ({ data: rows.filter((row) => !id || row.id === id).slice(0, n), error: null }),
      }
      return query
    }
    if (table === 'appointments') {
      const query = {
        select: () => query,
        eq: () => query,
        neq: () => query,
        gte: () => query,
        lte: async () => ({ data: [], error: availabilityError }),
        insert: (payload) => {
          writes.push({ table, payload })
          return { select: () => ({ single: async () => ({ data: { id: 'booked', ...payload }, error: null }) }) }
        },
      }
      return query
    }
    if (table === 'notifications' || table === 'chat_logs') {
      const save = async (payload) => { writes.push({ table, payload }); return { error: null } }
      return { insert: save, upsert: save }
    }
    throw new Error('Unstubbed table ' + table)
  }
  return { from, writes }
}

test('deployment identity fails closed and public aliases only confirm the configured agency', async (t) => {
  const previous = process.env.ESTATECALL_BUSINESS_ID
  delete process.env.ESTATECALL_BUSINESS_ID
  t.after(() => {
    if (previous === undefined) delete process.env.ESTATECALL_BUSINESS_ID
    else process.env.ESTATECALL_BUSINESS_ID = previous
  })
  const resolveAgency = resolver.resolveDeploymentBusiness
  assert.equal((await resolveAgency(null)).status, 503)
  assert.equal((await resolveAgency(fakeDb([]))).status, 503)
  assert.equal((await resolveAgency(fakeDb(agencies), { slugs: ['alpha'] })).status, 503)
  assert.equal((await resolveAgency(fakeDb([agencies[0]]))).business.id, agencyA)
  assert.equal((await resolveAgency(fakeDb([agencies[0]]), { slugs: ['beta'] })).status, 404)
  process.env.ESTATECALL_BUSINESS_ID = agencyA
  assert.equal((await resolveAgency(fakeDb(agencies), { slugs: ['alpha', 'alpha'], ids: [agencyA] })).business.id, agencyA)
  assert.equal((await resolveAgency(fakeDb(agencies), { slugs: ['alpha', 'beta'] })).status, 404)
  assert.equal((await resolveAgency(fakeDb([agencies[1]]))).status, 503)
})

test('valid public booking and transcript write use the verified agency', async (t) => {
  const previous = process.env.ESTATECALL_BUSINESS_ID
  process.env.ESTATECALL_BUSINESS_ID = agencyA
  t.after(() => {
    if (previous === undefined) delete process.env.ESTATECALL_BUSINESS_ID
    else process.env.ESTATECALL_BUSINESS_ID = previous
  })
  const db = fakeDb([agencies[0]])
  const stubs = {
    '@/lib/business/deployment-context': resolver,
    '@/lib/whatsapp/supabase': { createServiceClient: () => db },
  }
  const { POST } = loadModule('src/app/api/book-appointment/route.ts', stubs)
  const request = (body, method = 'POST') => new Request('https://alpha.example/api', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const time = '2027-01-01T15:00:00Z'
  assert.equal((await POST(request({ name: 'Sarah', time, businessSlug: 'alpha', business_id: agencyB }))).status, 404)
  assert.deepEqual(db.writes, [])
  assert.equal((await POST(request({ name: 'Sarah', time, businessSlug: 'alpha' }))).status, 200)
  const { PUT } = loadModule('src/app/api/chat/route.ts', {
    ...stubs,
    '@/lib/ai/tool-chat': {},
    '@/lib/gemini': {},
    '@/ai/tools': {},
    '@/lib/ai/config': {},
    '@/lib/ai/generate': {},
    '@/lib/ai/agent-resolver': {},
    '@/lib/ai/query': {},
  })
  const messages = [{ role: 'user', parts: 'hello' }]
  const sessionId = '90000000-0000-4000-8000-000000000001'
  assert.equal((await PUT(request({ businessSlug: 'beta', sessionId, messages }, 'PUT'))).status, 404)
  assert.equal((await PUT(request({ businessSlug: 'alpha', sessionId: 'legacy-session', messages }, 'PUT'))).status, 400)
  assert.equal((await PUT(request({ businessSlug: 'alpha', sessionId, messages }, 'PUT'))).status, 200)
  assert.deepEqual(db.writes.map(({ table, payload }) => [table, payload.business_id]),
    [['appointments', agencyA], ['notifications', agencyA], ['chat_logs', agencyA]])
})
