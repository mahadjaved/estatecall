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
  await replay(db, manifest.slice(prePhase2, manifest.indexOf('migrations/add_crm_client_identity.sql')))
  await replay(db, manifest.slice(prePhase2, manifest.indexOf('migrations/add_crm_client_identity.sql')))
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
    '@/lib/crm/identity': loadModule('src/lib/crm/identity.ts'),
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

test('Phase 3 preserves explicit identities, reviews uncertain matches, and scopes client history', async (t) => {
  const db = await createFixture()
  t.after(() => db.close())
  const start = manifest.indexOf('migrations/add_crm_client_identity.sql')
  assert.ok(start > 0)
  await replay(db, manifest.slice(0, start))
  await seedAgencyRows(db)
  const { rows: seeded } = await db.query("SELECT id FROM leads WHERE business_id=$1 AND name='A assigned'", [agencyA])
  const existing = seeded[0].id
  const { rows: contacts } = await db.query(
    "UPDATE contacts SET lead_id=$1,assigned_to=$2 WHERE business_id=$3 RETURNING id", [existing, agent, agencyA],
  )
  const contactId = contacts[0].id
  await db.query("UPDATE leads SET email='person@example.test' WHERE id=$1", [existing])

  await replay(db, manifest.slice(start))

  const call = async (statement, args) => (await db.query(statement, args)).rows[0].result
  const capture = (agency, source, event, profile, contact = null, session = null) => call(
    'SELECT crm_resolve_client($1,$2,$3,$4,$5,$6) AS result',
    [agency, source, event, JSON.stringify(profile), contact, session],
  )
  const linked = await capture(agencyA, 'whatsapp', 'wa-message-1', {}, contactId)
  assert.equal(linked.lead_id, existing)

  const phoneLess = await db.query("INSERT INTO contacts (business_id,wa_user_id) VALUES ($1,'PK.123') RETURNING id", [agencyA])
  const phoneLessId = phoneLess.rows[0].id
  const [one, replayed] = await Promise.all([
    capture(agencyA, 'whatsapp', 'wa-no-phone', { name: 'A assigned' }, phoneLessId),
    capture(agencyA, 'whatsapp', 'wa-no-phone', { name: 'A assigned' }, phoneLessId),
  ])
  assert.ok(one.lead_id)
  assert.notEqual(one.lead_id, existing)
  assert.equal(one.lead_id, replayed.lead_id)
  assert.equal(one.inquiry_id, replayed.inquiry_id)
  assert.equal(one.created, true)
  assert.equal(replayed.created, false)

  const session = '90000000-0000-4000-8000-000000000011'
  const site = await capture(agencyA, 'website', session, { email: 'PERSON@example.test' }, null, session)
  assert.ok(site.review_id)
  assert.notEqual(site.lead_id, existing)
  const beta = await capture(agencyB, 'website', session, { email: 'PERSON@example.test' }, null, session)
  assert.equal(beta.review_id, null)
  const { rows: log } = await db.query(
    "INSERT INTO chat_logs (business_id,session_id,public_session_id,messages) VALUES ($1,$2::text,$2::text::uuid,'[]') RETURNING lead_id",
    [agencyA, session],
  )
  assert.equal(log[0].lead_id, site.lead_id)
  const { rows: viewing } = await db.query(
    "INSERT INTO appointments (business_id,lead_name,scheduled_at,crm_website_session_id) VALUES ($1,'A assigned',now(),$2) RETURNING id,lead_id",
    [agencyA, session],
  )
  assert.equal(viewing[0].lead_id, site.lead_id)
  assert.equal(await call('SELECT crm_review_identity($1,$2,$3,$4) AS result', [agencyA,site.review_id,ownerA,existing]), true)
  await capture(agencyA, 'website', session, { name: 'Different Name' }, null, session)
  const verified = await db.query('SELECT name FROM leads WHERE id=$1', [existing])
  assert.equal(verified.rows[0].name, 'A assigned')
  const verifiedViewing = await db.query('SELECT lead_id FROM appointments WHERE id=$1', [viewing[0].id])
  assert.equal(verifiedViewing.rows[0].lead_id, existing)

  const edit = (id, contact, version, patch) => call(
    "SELECT crm_save_client_profile($1,$2,true,$3,$4,$5,$6) AS result",
    [agencyA,ownerA,id,contact,version,JSON.stringify(patch)],
  )
  const saved = await edit(existing,null,1,{ email: null })
  assert.equal(saved.lead.email, null)
  const sidebar = await db.query('SELECT email FROM contacts WHERE id=$1',[contactId])
  assert.equal(sidebar.rows[0].email, null)
  const stale = await edit(null,contactId,1,{ name: 'Stale value' })
  assert.equal(stale.conflict, 'stale_profile')
  const savedFromChat = await edit(null,contactId,2,{ name: 'Updated from inbox' })
  assert.equal(savedFromChat.lead.name, 'Updated from inbox')
  const providerRefresh = await call('SELECT resolve_whatsapp_contact($1,$2,$3,NULL,$4) AS result',
    [agencyA,'15550000100','PK.987','Provider display name'])
  assert.equal(providerRefresh.contact.name, 'Updated from inbox')
  const restoreEmail = await edit(existing,null,3,{ email: 'updated@example.test' })
  assert.equal(restoreEmail.lead.email,'updated@example.test')
  const clearFromChat = await edit(null,contactId,4,{ email: null })
  assert.equal(clearFromChat.lead.email,null)
  assert.equal(clearFromChat.contact.email,null)


  await db.query("UPDATE business_members SET permissions=permissions || '{\"whatsapp\":\"full\"}' WHERE business_id=$1 AND user_id=$2", [agencyA,agent])
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.equal(await call("SELECT crm_assign_chat($1,$2,$3,'manual',$4,NULL,NULL) AS result", [agencyA,phoneLessId,agent,ownerA]), true)
  }
  const assignments = await db.query('SELECT id FROM chat_assignments WHERE business_id=$1 AND contact_id=$2', [agencyA,phoneLessId])
  assert.equal(assignments.rows.length, 1)
  await db.query("INSERT INTO messages (business_id,contact_id,sender,content) VALUES ($1,$2,'user','Explicit history')",[agencyA,contactId])
  await asRole(db,'authenticated',ownerA,async (tx) => {
    const rows = await tx.query('SELECT kind,detail FROM crm_client_timeline($1,$2)',[agencyA,existing])
    assert.ok(rows.rows.some((row) => row.kind === 'transcript'))
    assert.ok(rows.rows.some((row) => row.kind === 'whatsapp_message' && row.detail === 'Explicit history'))
    const outside = await tx.query('SELECT kind FROM crm_client_timeline($1,$2)',[agencyB,beta.lead_id])
    assert.deepEqual(outside.rows,[])
    const isolated = await tx.query('SELECT kind FROM crm_client_timeline($1,$2)',[agencyA,one.lead_id])
    assert.ok(!isolated.rows.some((row) => row.kind === 'whatsapp_message'))
  })

  await asRole(db,'authenticated',agent,async (tx) => {
    const timeline = await tx.query('SELECT kind FROM crm_client_timeline($1,$2)',[agencyA,existing])
    assert.ok(timeline.rows.some((row) => row.kind === 'whatsapp_message'))
    assert.ok(!timeline.rows.some((row) => row.kind === 'transcript'))
  })

  const denied = await asRole(db,'authenticated',agent,async (tx) => {
    const rows = await tx.query('SELECT claim_privilege FROM (SELECT has_function_privilege(current_user, $1, \'EXECUTE\') AS claim_privilege) v',[
      'crm_resolve_client(uuid,text,text,jsonb,uuid,uuid,uuid,uuid,uuid,boolean)',
    ])
    return rows.rows[0].claim_privilege
  })
  assert.equal(denied,false)
  await testNativeVoiceClientLinks(db)
})

async function testNativeVoiceClientLinks(db) {
  await replay(db, ['migrations/add_native_website_voice.sql','migrations/add_native_website_voice_actions.sql',
    'migrations/link_native_voice_crm_clients.sql'])
  const sessionId = '90000000-0000-4000-8000-000000000020'
  await db.query(`
    INSERT INTO native_voice_sessions (id,business_id,request_id,visitor_id,token_hash,status,expires_at)
     VALUES ($1,$2,gen_random_uuid(),gen_random_uuid(),'hash','connected',now()+interval '1 hour')
  `,[sessionId,agencyA])
  const save = JSON.stringify({ name: 'Voice prospect', email: 'voice@example.test' })
  await db.query("SELECT apply_native_voice_action($1,'save_contact',$2)",[sessionId,save])
  await db.query("SELECT apply_native_voice_action($1,'save_contact',$2)",[sessionId,save])
  await db.query("SELECT apply_native_voice_action($1,'request_viewing',$2)",[sessionId,JSON.stringify({ confirmed: true, scheduled_at: new Date(Date.now() + 86400000).toISOString() })])
  const result = await db.query(`
    SELECT i.lead_id,a.lead_id AS booked_lead FROM crm_inquiries i
      JOIN native_voice_sessions s ON s.id=i.session_id AND s.business_id=i.business_id
      JOIN appointments a ON a.id=s.appointment_id AND a.business_id=s.business_id
    WHERE s.id=$1
  `,[sessionId])
  assert.equal(result.rows.length,1)
  assert.equal(result.rows[0].lead_id,result.rows[0].booked_lead)
}
