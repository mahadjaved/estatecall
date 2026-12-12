const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { test } = require('node:test')
const { PGlite } = require('@electric-sql/pglite')
const { uuid_ossp } = require('@electric-sql/pglite/contrib/uuid_ossp')
const { pgcrypto } = require('@electric-sql/pglite/contrib/pgcrypto')
const { btree_gist } = require('@electric-sql/pglite/contrib/btree_gist')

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

const fixtureSql = `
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
  `

async function createFixture() {
  const db = new PGlite({ extensions: { uuid_ossp, pgcrypto, btree_gist } })
  await db.exec(fixtureSql)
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
  const restored = new PGlite({ extensions: { uuid_ossp, pgcrypto, btree_gist }, loadDataDir: await db.dumpDataDir() })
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
  db.rpc = async (_name, values) => {
    db.writes.push({ table: 'booking_command', payload: { business_id: values.p_business } })
    return { data: { appointment: { id: 'booked', lead_name: 'Sarah' }, replayed: false, confirmation: null } }
  }
  const contract = loadModule('src/lib/crm/booking/contract.ts')
  const service = loadModule('src/lib/crm/booking/service.ts', {
    './contract': contract, './outbox': { dispatchBookings: async () => null },
  })
  const stubs = {
    '@/lib/business/deployment-context': resolver,
    '@/lib/crm/identity': loadModule('src/lib/crm/identity.ts'),
    '@/lib/whatsapp/supabase': { createServiceClient: () => db },
  }
  const publicBooking = loadModule('src/lib/crm/booking/public.ts', { ...stubs, './service': service })
  const { POST } = loadModule('src/app/api/book-appointment/route.ts', { '@/lib/crm/booking/public': publicBooking })
  const { POST: widget } = loadModule('src/app/api/widget/appointments/route.ts', { '@/lib/crm/booking/public': publicBooking })
  const request = (body, method = 'POST') => new Request('https://alpha.example/api', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const time = '2027-01-01T15:00:00Z'
  assert.equal((await POST(request({ name: 'Sarah', time, businessSlug: 'alpha', business_id: agencyB }))).status, 404)
  assert.deepEqual(db.writes, [])
  assert.equal((await POST(request({ name: 'Sarah', time, businessSlug: 'alpha' }))).status, 201)
  assert.equal((await widget(request({ name: 'Sarah', time, businessSlug: 'alpha' }))).status, 201)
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
    [['booking_command', agencyA], ['booking_command', agencyA], ['chat_logs', agencyA]])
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

  await replay(db, manifest.slice(start, manifest.indexOf('migrations/add_crm_booking_contract.sql')))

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

test('Phase 5 keeps buyer and seller work independent and completes next actions once', async (t) => {
  const db = await createFixture()
  t.after(() => db.close())
  await replay(db, manifest.slice(0, manifest.indexOf('migrations/add_crm_booking_contract.sql')))
  await seedAgencyRows(db)
  const { rows: assigned } = await db.query("SELECT id,status FROM leads WHERE business_id=$1 AND name='A assigned'", [agencyA])
  const clientId = assigned[0].id
  const { randomUUID } = require('node:crypto')
  const dueAt = new Date(Date.now() + 86_400_000).toISOString()
  const nextAction = { title: 'Call the client', kind: 'call', dueAt, timezone: 'Asia/Karachi' }
  const makeOpportunity = (intent, overrides = {}) => ({
    intent, title: 'Client ' + intent, stage: intent === 'buyer' ? 'active_search' : 'listing_preparation',
    nextAction, requirements: {
      currency: 'PKR', budgetMin: 100000, budgetMax: 150000, bedrooms: 3, details: { areas: ['Gulberg'] },
    },
    ...overrides,
  })
  const command = (action, payload, { requestId = randomUUID(), actor = ownerA, agency = agencyA } = {}) =>
    asRole(db, 'service_role', null, async (tx) => {
      const { rows } = await tx.query('SELECT crm_work_command($1,$2,$3,$4,$5,$6) AS result',
        [agency, actor, clientId, requestId, action, JSON.stringify(payload)])
      return rows[0].result
    })

  const buyerRequest = randomUUID()
  const buyer = await command('create', makeOpportunity('buyer', { ownerId: agent }), { requestId: buyerRequest })
  assert.deepEqual(await command('create', makeOpportunity('buyer', { ownerId: agent }), { requestId: buyerRequest }), buyer)
  await assert.rejects(command('create', makeOpportunity('seller'), { requestId: buyerRequest }), /request_mismatch/)
  const seller = await command('create', makeOpportunity('seller'))
  assert.notEqual(buyer.opportunityId, seller.opportunityId)
  assert.notEqual(buyer.taskId, seller.taskId)
  assert.equal((await db.query('SELECT status FROM leads WHERE id=$1', [clientId])).rows[0].status, assigned[0].status)
  assert.equal((await db.query('SELECT count(*) FROM crm_requirements')).rows[0].count, 2)

  await assert.rejects(command('create', makeOpportunity('buyer', { ownerId: viewer })), /ineligible_owner/)
  await assert.rejects(command('create', makeOpportunity('buyer'), { actor: ownerB, agency: agencyB }), /client_unavailable/)
  await assert.rejects(command('create', makeOpportunity('buyer'), { actor: viewer }), /client_unavailable/)
  await assert.rejects(command('create', makeOpportunity('seller', { stage: 'active_search' })), { code: '23514' })
  await assert.rejects(command('create', makeOpportunity('seller', {
    requirements: { currency: 'PKR', budgetMin: 200, budgetMax: 100 },
  })), { code: '23514' })
  await assert.rejects(asRole(db, 'service_role', null, (tx) =>
    tx.query('UPDATE crm_tasks SET is_primary=false WHERE id=$1',[buyer.taskId])), /primary_action_required/)

  await command('task_defer', { taskId: buyer.taskId, version: 1, dueAt, timezone: 'Asia/Karachi' }, { actor: agent })
  const snoozed = await db.query('SELECT state,due_at,timezone,version FROM crm_tasks WHERE id=$1',[buyer.taskId])
  assert.deepEqual(snoozed.rows.map((row) => [row.state,row.timezone,row.version]), [['snoozed','Asia/Karachi',2]])
  assert.equal(new Date(snoozed.rows[0].due_at).toISOString(), dueAt)

  await assert.rejects(command('task_complete', { taskId: buyer.taskId, version: 2, outcome: 'no_answer' }, { actor: agent }), /primary_action_required/)
  await assert.rejects(command('task_complete', { taskId: buyer.taskId, version: 2, nextAction }, { actor: agent }), /call_outcome_required/)
  const complete = { taskId: buyer.taskId, version: 2, outcome: 'left_voicemail', stage: 'viewing',
    notes: 'Requested a callback.', nextAction: { ...nextAction, title: 'Arrange viewing', kind: 'arrange_viewing' } }
  const completeId = randomUUID()
  const first = await command('task_complete', complete, { actor: agent, requestId: completeId })
  assert.deepEqual(await command('task_complete', complete, { actor: agent, requestId: completeId }), first)
  await assert.rejects(command('task_complete', complete, { actor: agent }), /stale_work/)
  const { rows: tasks } = await db.query('SELECT title,state,is_primary,outcome FROM crm_tasks WHERE opportunity_id=$1 ORDER BY state', [buyer.opportunityId])
  assert.deepEqual(tasks, [
    { title: 'Call the client', state: 'completed', is_primary: true, outcome: 'left_voicemail' },
    { title: 'Arrange viewing', state: 'open', is_primary: true, outcome: null },
  ])
  assert.equal((await db.query("SELECT count(*) FROM crm_activities WHERE kind='call_logged'")).rows[0].count,1)
  assert.equal((await db.query('SELECT stage FROM crm_opportunities WHERE id=$1', [buyer.opportunityId])).rows[0].stage,'viewing')

  await command('pause', { opportunityId: seller.opportunityId, version: 1, reason: 'Waiting for listing documents', reviewAt: dueAt, timezone: 'Asia/Karachi' })
  const savedPause = await db.query('SELECT state,review_at FROM crm_opportunities WHERE id=$1',[seller.opportunityId])
  assert.equal(savedPause.rows[0].state,'paused')
  assert.equal(new Date(savedPause.rows[0].review_at).toISOString(),dueAt)
  await command('reopen', { opportunityId: seller.opportunityId, version: 2, nextAction })
  await command('reassign', { opportunityId: seller.opportunityId, version: 3, ownerId: agent })
  const moved = await db.query("SELECT assigned_to FROM crm_tasks WHERE opportunity_id=$1 AND state='open'",[seller.opportunityId])
  assert.deepEqual(moved.rows,[{ assigned_to: agent }])
  await command('close', { opportunityId: seller.opportunityId, version: 4, state: 'lost', reason: 'Client paused sale indefinitely' }, { actor: agent })
  assert.equal((await db.query('SELECT state FROM crm_opportunities WHERE id=$1',[seller.opportunityId])).rows[0].state,'lost')
  const newSeller = await command('create', makeOpportunity('seller'))
  assert.notEqual(newSeller.opportunityId,seller.opportunityId)

  const optOut = { channel: 'whatsapp', purpose: 'marketing', status: 'opted_out', evidence: 'Client asked to stop marketing' }
  const consentRequest = randomUUID()
  await command('consent', optOut, { requestId: consentRequest })
  await command('consent', optOut, { requestId: consentRequest })
  await command('consent', { ...optOut, purpose: 'service', status: 'opted_in', evidence: 'Client confirmed viewing messages' })
  await asRole(db, 'service_role', null, async (tx) => {
    const { rows } = await tx.query("SELECT purpose,status FROM crm_current_consent($1,$2,'whatsapp')",[agencyA,clientId])
    assert.deepEqual(rows,[{purpose:'marketing',status:'opted_out'},{purpose:'service',status:'opted_in'}])
    const { rows: events } = await tx.query('SELECT count(*) FROM crm_consent_events')
    assert.equal(events[0].count,2)
  })
})

test('next-action dates use the selected timezone and reject ambiguous clock times', () => {
  const { dueInstant, quickDueDate } = loadModule('src/lib/crm/work-dates.ts')
  assert.equal(dueInstant('2027-01-02T09:00', 'Asia/Karachi'), '2027-01-02T04:00:00.000Z')
  assert.equal(quickDueDate('Asia/Karachi', 1, Date.parse('2027-01-02T21:00:00Z')), '2027-01-04T09:00')
  assert.throws(() => dueInstant('2027-03-14T02:30', 'America/New_York'), /does not exist/)
  assert.throws(() => dueInstant('2027-11-07T01:30', 'America/New_York'), /occurs twice/)
})

test('WhatsApp consent keeps service and marketing decisions separate', async () => {
  const { whatsappConsent, isBlockedTemplate } = loadModule('src/lib/crm/consent.ts')
  const db = { rpc: async (name, input) => {
    assert.equal(name, 'crm_current_consent')
    assert.equal(input.p_channel, 'whatsapp')
    return { data: [{ purpose: 'marketing', status: 'opted_out' }, { purpose: 'service', status: 'opted_in' }], error: null }
  } }
  assert.deepEqual(await whatsappConsent(db, agencyA, 'client'), { serviceBlocked: false, marketingBlocked: true })
  assert.equal(isBlockedTemplate(true, 'MARKETING'), true)
  assert.equal(isBlockedTemplate(true, undefined), true)
  assert.equal(isBlockedTemplate(true, 'UTILITY'), false)
  assert.equal(isBlockedTemplate(false, 'MARKETING'), false)
  assert.equal(await whatsappConsent({ rpc: async () => ({ error: { message: 'unavailable' } }) }, agencyA, 'client'), null)
})

test('manual WhatsApp rejects an explicit opt-out before sending', async () => {
  const contact = { id: 'contact-1', phone_number: '15550000000', lead_id: 'client-1', last_inbound_at: new Date().toISOString() }
  const consent = loadModule('src/lib/crm/consent.ts')
  let serviceBlocked = true
  let templateLookups = 0
  const db = {
    from(table) {
      assert.equal(table, 'contacts', 'opt-outs should stop before a send claim or write')
      const query = {
        select: () => query, eq: () => query, limit: () => query,
        maybeSingle: async () => ({ data: contact }),
      }
      return query
    },
    rpc: async () => ({ data: [{ status: 'opted_out', purpose: serviceBlocked ? 'service' : 'marketing' }], error: null }),
  }
  const { POST } = loadModule('src/app/api/whatsapp/send/route.ts', {
    '@/lib/business/require-role': {
      requirePermission: async () => ({ isOwner: true, businessId: agencyA, userId: ownerA }), isDenied: () => false,
    },
    '@/lib/whatsapp/config': {
      ensureConfigRow: async () => ({ phone_number_id: 'example-phone', access_token: 'example-key', waba_id: 'example-waba' }),
      getWebhookUrl: () => 'https://agency.example/api/whatsapp/webhook',
    },
    '@/lib/whatsapp/graph': {
      fetchApprovedTemplates: async () => {
        templateLookups++
        return { ok: true, data: { data: [{ id: 'template-1', name: 'newsletter', language: 'en', status: 'APPROVED', category: 'MARKETING' }] } }
      },
    },
    '@/lib/whatsapp/interactive': { interactiveMessage: { safeParse: () => ({ success: false }) } },
    '@/lib/whatsapp/templates': { templateComponents: () => [], renderTemplate: () => 'News' },
    '@/lib/whatsapp/outbound': {
      sendAndRecordText: async () => assert.fail('Service opt-out reached provider'),
      sendAndRecordTemplate: async () => assert.fail('Marketing opt-out reached provider'),
    },
    '@/lib/whatsapp/media': {},
    '@/lib/whatsapp/supabase': { createServiceClient: () => db },
    '@/lib/crm/consent': consent,
    '@/lib/crm/identity': {},
    '@/lib/whatsapp/store': {},
    '@/lib/flows/engine': {},
  })
  const send = (body) => POST({
    json: async () => ({ contactId: contact.id, ...body }),
    nextUrl: { origin: 'https://agency.example' },
  })
  const service = await send({ content: 'Your viewing is on Friday.' })
  assert.equal(service.status, 403)
  assert.match((await service.json()).error, /opted out of WhatsApp messages/)
  assert.equal(templateLookups, 0)
  serviceBlocked = false
  const marketing = await send({ templateName: 'newsletter', templateId: 'template-1', templateLanguage: 'en' })
  assert.equal(marketing.status, 403)
  assert.match((await marketing.json()).error, /opted out of WhatsApp marketing/)
  assert.equal(templateLookups, 1)
})

const phase4Start = manifest.indexOf('migrations/add_crm_booking_contract.sql')
const bookingFiles = manifest.slice(phase4Start)
const nextSlot = (offset = 0) => new Date(Math.ceil((Date.now() + 86400000) / 900000) * 900000 + offset * 60000).toISOString()
const bookingSql = 'SELECT crm_booking_mutate($1,$2,$3,$4,$5) AS result'
const book = async (db, request, body, { agency = agencyA, actor = null, source = 'website' } = {}) =>
  (await db.query(bookingSql, [agency, actor, source, request, JSON.stringify(body)])).rows[0].result

test('Phase 4 upgrade preserves overlaps and IDs, checks scope, and applies transitions atomically', async (t) => {
  const db = await createFixture()
  t.after(() => db.close())
  await replay(db, manifest.slice(0, phase4Start))
  await seedAgencyRows(db)
  const slot = nextSlot()
  await db.query('UPDATE appointments SET scheduled_at=$1 WHERE business_id=$2', [slot, agencyA])
  const snapshot = async () => (await db.query('SELECT id,lead_id,assigned_to,scheduled_at FROM appointments ORDER BY id')).rows
  const before = await snapshot()

  await replay(db, bookingFiles)
  await replay(db, bookingFiles)
  assert.deepEqual(await snapshot(), before)
  const reviews = await db.query('SELECT missing_owner,has_overlap FROM crm_booking_legacy_review WHERE business_id=$1', [agencyA])
  assert.equal(reviews.rows.length, 2)
  assert.ok(reviews.rows.every((review) => review.has_overlap))
  const create = { command: 'create', name: 'Public customer', email: 'customer@example.test', scheduledAt: slot }
  await assert.rejects(book(db, 'legacy-collides', create), { code: '23P01' })
  assert.equal((await db.query('SELECT count(*)::int AS n FROM crm_booking_outbox')).rows[0].n, 0)

  const options = { actor: ownerA, source: 'schedule' }
  const reserved = await book(db, 'booking-first', { ...create, scheduledAt: nextSlot(45) }, options)
  const id = reserved.appointment.id
  assert.equal(reserved.confirmation, 'queued')
  assert.ok(reserved.appointment.lead_id)
  const repeat = await book(db, 'booking-first', { ...create, scheduledAt: nextSlot(45) }, options)
  assert.equal(repeat.appointment.id, id)
  assert.equal(repeat.replayed, true)
  await assert.rejects(book(db, 'booking-first', { ...create, scheduledAt: nextSlot(60) }, options), { code: '23505' })
  await assert.rejects(book(db, 'invalid-slot', { ...create, scheduledAt: nextSlot(46) }), { code: '22023' })
  await assert.rejects(book(db, 'viewer-create', { ...create, scheduledAt: nextSlot(90) },
    { actor: viewer, source: 'schedule' }), { code: '42501' })
  await assert.rejects(book(db, 'wrong-agency', { command: 'cancel', id, version: 1 },
    { agency: agencyB, actor: ownerB, source: 'viewings' }), { code: 'P0002' })

  const second = await book(db, 'second-confirmed', { ...create, scheduledAt: nextSlot(90) })
  assert.notEqual(second.appointment.id, id)
  await assert.rejects(book(db, 'failed-reschedule', { command: 'reschedule', id, version: 1, scheduledAt: nextSlot(90) }, options),
    { code: '23P01' })

  await db.query("INSERT INTO crm_booking_portal_tokens VALUES ('scoped-hash',$1,now()+interval '1 day',NULL)", [id])
  await db.query("INSERT INTO crm_booking_portal_tokens VALUES ('expired-hash',$1,now()-interval '1 day',NULL)", [id])
  const portal = { source: 'portal' }
  await assert.rejects(book(db, 'portal-cross-scope', { command: 'cancel', id: second.appointment.id, version: 1, tokenHash: 'scoped-hash' }, portal), { code: 'P0002' })
  await assert.rejects(book(db, 'portal-expired', { command: 'cancel', id, version: 1, tokenHash: 'expired-hash' }, portal), { code: 'P0002' })
  await assert.rejects(book(db, 'portal-approve', { command: 'approve', id, version: 1, tokenHash: 'scoped-hash' }, portal), { code: '42501' })

  const requested = await book(db, 'portal-requests', {
    command: 'request_reschedule', id, version: 1, tokenHash: 'scoped-hash', scheduledAt: nextSlot(90),
  }, portal)
  assert.equal(new Date(requested.appointment.scheduled_at).toISOString(), nextSlot(45))
  const rescheduleId = (await db.query('SELECT id FROM reschedule_requests WHERE appointment_id=$1', [id])).rows[0].id
  const approve = { command: 'approve_reschedule', id, version: 2, rescheduleId }
  await assert.rejects(book(db, 'approve-reschedule', approve, options), { code: '23P01' })
  assert.equal((await db.query('SELECT status FROM reschedule_requests WHERE id=$1', [rescheduleId])).rows[0].status, 'pending')
  await book(db, 'cancel-conflict', { command: 'cancel', id: second.appointment.id, version: 1 }, options)
  const moved = await book(db, 'approve-reschedule', approve, options)
  assert.equal(moved.appointment.id, id)
  assert.equal(new Date(moved.appointment.scheduled_at).toISOString(), nextSlot(90))
  await assert.rejects(book(db, 'complete-stale', { command: 'complete', id, version: 2 }, options), { code: '23505' })
  await db.query("UPDATE crm_booking_portal_tokens SET revoked_at=now() WHERE appointment_id=$1", [id])
  await assert.rejects(book(db, 'portal-revoked', { command: 'cancel', id, version: 3, tokenHash: 'scoped-hash' }, portal), { code: 'P0002' })

  await asRole(db, 'authenticated', ownerA, (tx) =>
    assert.rejects(tx.query("UPDATE appointments SET notes='bypass'"), { code: '42501' }))
})

test('Phase 4 WhatsApp confirms only its draft, replays the saved ID, and reconciles early receipts', async (t) => {
  const db = await createFixture()
  t.after(() => db.close())
  await replay(db, manifest)
  await db.query('INSERT INTO auth.users (id) VALUES ($1)', [ownerA])
  await db.query("INSERT INTO businesses (id,user_id,name,slug) VALUES ($1,$2,'Agency','agency')", [agencyA, ownerA])
  const contactId = (await db.query("INSERT INTO contacts (business_id,phone_number,name) VALUES ($1,'15550000123','WhatsApp') RETURNING id", [agencyA])).rows[0].id
  await db.query("INSERT INTO whatsapp_appointment_drafts (business_id,contact_id,data) VALUES ($1,$2,'{\"bookingToken\":\"current-token\"}')", [agencyA, contactId])
  const create = { command: 'create', contactId, name: 'WhatsApp', scheduledAt: nextSlot() }
  const options = { source: 'whatsapp' }
  await assert.rejects(book(db, 'previous-token', create, options), { message: /stale_draft/ })
  const saved = await book(db, 'current-token', create, options)
  assert.equal(saved.appointment.crm_contact_id, contactId)
  assert.ok(saved.appointment.lead_id)
  await db.query('DELETE FROM whatsapp_appointment_drafts')
  assert.equal((await book(db, 'current-token', create, options)).appointment.id, saved.appointment.id)

  await db.query("INSERT INTO whatsapp_delivery_receipts (business_id,wa_message_id,status) VALUES ($1,'wamid.early','failed')", [agencyA])
  await db.exec("UPDATE crm_booking_outbox SET state='accepted',provider_id='wamid.early' WHERE channel='whatsapp'")
  await db.query("SELECT crm_booking_reconcile_whatsapp($1,'wamid.early')", [agencyA])
  assert.equal((await book(db, 'current-token', create, options)).confirmation, 'failed')
  await db.query("UPDATE whatsapp_delivery_receipts SET status='delivered' WHERE business_id=$1", [agencyA])
  assert.equal((await book(db, 'current-token', create, options)).confirmation, 'accepted')
})

test('Phase 4 native voice replays a pending request, leaving the time available until approval', async (t) => {
  const db = await createFixture()
  t.after(() => db.close())
  await replay(db, manifest)
  await replay(db, ['add_native_website_voice','add_native_website_voice_actions','link_native_voice_crm_clients','link_native_voice_crm_booking']
    .map((name) => 'migrations/' + name + '.sql'))
  await db.query('INSERT INTO auth.users (id) VALUES ($1)', [ownerA])
  await db.query("INSERT INTO businesses (id,user_id,name,slug) VALUES ($1,$2,'Agency','agency')", [agencyA, ownerA])
  const sessionId = (await db.query(`INSERT INTO native_voice_sessions
    (business_id,request_id,visitor_id,token_hash,status,expires_at)
    VALUES ($1,gen_random_uuid(),gen_random_uuid(),'hash','connected',now()+interval '1 hour') RETURNING id`, [agencyA])).rows[0].id
  await db.query("SELECT apply_native_voice_action($1,'save_contact',$2)", [sessionId, JSON.stringify({ name: 'Voice', email: 'voice@example.test' })])
  const time = nextSlot()
  const values = JSON.stringify({ confirmed: true, scheduled_at: time })
  await db.query("SELECT apply_native_voice_action($1,'request_viewing',$2)", [sessionId, values])
  await db.query("SELECT apply_native_voice_action($1,'request_viewing',$2)", [sessionId, values])
  const { rows: [pending] } = await db.query("SELECT id,status,lead_id FROM appointments WHERE booking_source='website_voice'")
  assert.equal(pending.status, 'pending')
  assert.ok(pending.lead_id)
  assert.equal((await db.query("SELECT count(*)::int AS n FROM crm_booking_outbox WHERE channel='email'")).rows[0].n, 0)
  await book(db, 'widget-races-voice', { command: 'create', name: 'Widget', scheduledAt: time }, { source: 'widget' })
  await assert.rejects(book(db, 'approve-pending-voice', { command: 'approve', id: pending.id, version: 1 },
    { actor: ownerA, source: 'viewings' }), { code: '23P01' })
  assert.equal((await db.query('SELECT status FROM appointments WHERE id=$1', [pending.id])).rows[0].status, 'pending')
})

// PostgreSQL integration uses two connections to a disposable local cluster.
// PGlite exercises the full migration above but serializes queries on one connection.
test('Phase 4 PostgreSQL concurrent channels reserve one slot and replay the winner', {
  skip: !process.env.BOOKING_TEST_PG_MODULE || !process.env.BOOKING_TEST_PG_PORT,
}, async (t) => {
  const { Client } = require(process.env.BOOKING_TEST_PG_MODULE)
  const config = { host: '127.0.0.1', port: Number(process.env.BOOKING_TEST_PG_PORT),
    user: require('node:os').userInfo().username, database: 'postgres', connectionTimeoutMillis: 5000,
    statement_timeout: 15000 }
  const first = new Client(config)
  const second = new Client(config)
  await first.connect()
  t.after(() => first.end())
  await second.connect()
  t.after(() => second.end())
  await first.query(fixtureSql)
  await replay({ exec: (sql) => first.query(sql) }, manifest)
  await first.query('INSERT INTO auth.users (id) VALUES ($1)', [ownerA])
  await first.query("INSERT INTO businesses (id,user_id,name,slug) VALUES ($1,$2,'Concurrency','concurrency')", [agencyA, ownerA])

  const base = { command: 'create', name: 'Viewing customer', scheduledAt: nextSlot() }
  const dashboard = { actor: ownerA, source: 'schedule' }
  await first.query('BEGIN')
  const saved = await book(first, 'first-wins', base, dashboard)
  const secondPid = (await second.query('SELECT pg_backend_pid() AS pid')).rows[0].pid
  const contender = assert.rejects(book(second, 'website-racing', base), { code: '23P01' })
  try {
    for (let attempt = 0; attempt < 50; attempt++) {
      const blocked = await first.query("SELECT pg_stat_clear_snapshot();").then(() =>
        first.query("SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1", [secondPid]))
      if (blocked.rows[0]?.wait_event_type === 'Lock') break
      if (attempt === 49) assert.fail('The two transactions did not overlap on a PostgreSQL lock.')
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
  } finally {
    await first.query('COMMIT')
  }
  await contender
  const replayed = await book(second, 'first-wins', base, dashboard)
  assert.equal(replayed.appointment.id, saved.appointment.id)
  assert.equal(replayed.replayed, true)
  assert.equal((await first.query("SELECT count(*)::int AS n FROM appointments WHERE status='scheduled'")).rows[0].n, 1)
  assert.equal((await first.query("SELECT count(*)::int AS n FROM crm_booking_commands")).rows[0].n, 1)
  await book(second, 'adjacent-after-first', { ...base, scheduledAt: nextSlot(45) })
})

test('Phase 4 service dispatches only after a saved command and preserves a save when delivery fails', async () => {
  const events = []
  const service = loadModule('src/lib/crm/booking/service.ts', {
    './contract': loadModule('src/lib/crm/booking/contract.ts'),
    './outbox': { dispatchBookings: async (_db, id) => {
      events.push(['dispatch', id])
      throw new Error('Delivery unavailable')
    } },
  })
  const context = { businessId: agencyA, source: 'website' }
  const body = { requestId: 'stable-form-key', command: 'create', scheduledAt: nextSlot(), name: 'Sarah' }
  const db = {
    async rpc(_name, values) {
      events.push(['commit', values.p_request])
      return this.response
    },
    response: { error: { code: '23P01', message: 'slot_taken' } },
  }
  await assert.rejects(service.mutateAppointment(db, context, { ...body, scheduledAt: undefined }), { status: 400 })
  assert.deepEqual(events, [])
  await assert.rejects(service.mutateAppointment(db, context, body), { status: 409, code: 'slot_taken' })
  assert.deepEqual(events, [['commit', body.requestId]])
  db.response = { data: { appointment: { id: 'saved-viewing' }, confirmation: 'queued', replayed: false } }
  assert.equal((await service.mutateAppointment(db, context, body)).appointment.id, 'saved-viewing')
  assert.deepEqual(events.slice(1), [['commit', body.requestId], ['dispatch', 'saved-viewing']])
})

const bookingTaskMigration = 'migrations/link_crm_booking_tasks.sql'
const workTaskSql = 'SELECT crm_work_command($1,$2,$3,$4,$5,$6) AS result'
const work = async (db, lead, command, values) => (await db.query(workTaskSql,
  [agencyA, ownerA, lead, require('node:crypto').randomUUID(), command, JSON.stringify(values)])).rows[0].result
const bookingActor = { actor: ownerA, source: 'viewings' }
const nextAction = (kind, title) => ({ kind, title, dueAt: nextSlot(), timezone: 'UTC' })

async function seedBookingWork(db) {
  await db.query('INSERT INTO auth.users (id) VALUES ($1)', [ownerA])
  await db.query("INSERT INTO businesses (id,user_id,name,slug) VALUES ($1,$2,'Agency','agency')", [agencyA, ownerA])
  const clientId = (await db.query(
    "INSERT INTO leads (business_id,name,created_by) VALUES ($1,'Viewing client',$2) RETURNING id",
    [agencyA, ownerA],
  )).rows[0].id
  const { opportunityId, taskId } = await work(db, clientId, 'create', {
    intent: 'buyer', title: 'Buy a townhome', stage: 'active_search', nextAction: nextAction('arrange_viewing', 'Arrange a showing'),
  })
  return { clientId, opportunityId, taskId }
}

const tasksFor = async (db, opportunityId) => (await db.query(
  'SELECT * FROM crm_tasks WHERE opportunity_id=$1 ORDER BY title,id', [opportunityId],
)).rows

test('Phase 5 booking tasks install additively and move atomically through booking, retry, reschedule and completion', async (t) => {
  const db = await createFixture()
  t.after(() => db.close())
  await replay(db, manifest.slice(0, manifest.indexOf(bookingTaskMigration)))
  const { clientId, opportunityId, taskId } = await seedBookingWork(db)
  const create = { command: 'create', clientId, name: 'Viewing client', scheduledAt: nextSlot(120) }
  const oldBooking = await book(db, 'prior-booking', { ...create, scheduledAt: nextSlot() }, bookingActor)
  const before = await tasksFor(db, opportunityId)
  await replay(db, [bookingTaskMigration, bookingTaskMigration])
  assert.deepEqual((await tasksFor(db, opportunityId)).map(({ id,version,state }) => ({ id,version,state })),
    before.map(({ id,version,state }) => ({ id,version,state })))
  assert.equal((await book(db, 'prior-booking', { ...create, scheduledAt: nextSlot() }, bookingActor)).appointment.id, oldBooking.appointment.id)
  assert.equal((await tasksFor(db, opportunityId)).length, 1)

  const booked = await book(db, 'phase5-book', create, bookingActor)
  const appointmentId = booked.appointment.id
  const first = await tasksFor(db, opportunityId)
  const arranged = first.find((task) => task.id === taskId)
  const prepare = first.find((task) => task.booking_step === 'prepare')
  const outcome = first.find((task) => task.booking_step === 'outcome')
  assert.equal(arranged.state, 'completed')
  assert.equal(arranged.booking_appointment_id, appointmentId)
  assert.equal(prepare.is_primary, true)
  assert.equal(prepare.assigned_to, ownerA)
  assert.equal(new Date(prepare.due_at).toISOString(), nextSlot(90))
  assert.equal(new Date(outcome.due_at).toISOString(), nextSlot(165))
  assert.equal((await book(db, 'phase5-book', create, bookingActor)).appointment.id, appointmentId)
  assert.deepEqual(await tasksFor(db, opportunityId), first)
  assert.equal((await db.query("SELECT count(*)::int AS n FROM crm_activities WHERE kind='booking_tasks_create'")).rows[0].n, 1)

  const failed = { command: 'reschedule', id: appointmentId, version: 1, scheduledAt: nextSlot() }
  await assert.rejects(book(db, 'phase5-reschedule', failed, bookingActor), { code: '23P01' })
  assert.deepEqual(await tasksFor(db, opportunityId), first)
  const moved = await book(db, 'phase5-reschedule', { ...failed, scheduledAt: nextSlot(180) }, bookingActor)
  assert.equal(moved.appointment.id, appointmentId)
  const scheduled = await tasksFor(db, opportunityId)
  assert.equal(scheduled.length, 3)
  assert.equal(new Date(scheduled.find((task) => task.id === prepare.id).due_at).toISOString(), nextSlot(150))
  assert.equal(new Date(scheduled.find((task) => task.id === outcome.id).due_at).toISOString(), nextSlot(225))

  const completion = { command: 'complete', id: appointmentId, version: 2, outcome: 'Client asked for the floor plan' }
  await book(db, 'phase5-complete', completion, bookingActor)
  const completed = await tasksFor(db, opportunityId)
  assert.equal(completed.find((task) => task.id === outcome.id).notes, completion.outcome)
  assert.equal(completed.find((task) => task.id === outcome.id).state, 'completed')
  assert.equal(completed.find((task) => task.id === prepare.id).state, 'cancelled')
  const followUp = completed.find((task) => task.booking_step === 'follow_up')
  assert.equal(followUp.is_primary, true)
  assert.equal(followUp.booking_appointment_id, appointmentId)
  await book(db, 'phase5-complete', completion, bookingActor)
  assert.deepEqual(await tasksFor(db, opportunityId), completed)
})

test('Phase 5 booking tasks leave ambiguous opportunities alone and preserve unrelated primary work on cancellation', async (t) => {
  const db = await createFixture()
  t.after(() => db.close())
  await replay(db, manifest)
  const { clientId, opportunityId, taskId } = await seedBookingWork(db)
  const seller = await work(db, clientId, 'create', {
    intent: 'seller', title: 'Sell an apartment', nextAction: nextAction('arrange_viewing', 'Arrange a seller showing'),
  })
  const create = { command: 'create', clientId, name: 'Viewing client', scheduledAt: nextSlot() }
  await book(db, 'ambiguous-showing', create, bookingActor)
  assert.equal((await tasksFor(db, opportunityId)).length, 1)
  assert.equal((await tasksFor(db, seller.opportunityId)).length, 1)
  await work(db, clientId, 'task_complete', { taskId, version: 1, nextAction: nextAction('message','Confirm finance details') })
  await work(db, clientId, 'task_add', { opportunityId, version: 1, task: nextAction('arrange_viewing', 'Arrange a second showing') })

  const linked = await book(db, 'explicit-showing', { ...create, opportunityId, scheduledAt: nextSlot(60) }, bookingActor)
  const bookingId = linked.appointment.id
  const beforeCancel = await tasksFor(db, opportunityId)
  const primary = beforeCancel.find((task) => task.is_primary && task.state === 'open')
  assert.equal(primary.title, 'Confirm finance details')
  assert.equal(beforeCancel.find((task) => task.title === 'Arrange a second showing').state, 'completed')
  await db.query("INSERT INTO crm_booking_portal_tokens VALUES ('task-cancel-token',$1,now()+interval '1 day',NULL)",[bookingId])
  const cancel = { command: 'cancel', id: bookingId, tokenHash: 'task-cancel-token', version: 1 }
  await book(db, 'linked-customer-cancel', cancel, { source: 'portal' })
  const afterCancel = await tasksFor(db, opportunityId)
  assert.deepEqual(afterCancel.find((task) => task.id === primary.id), primary)
  assert.equal(afterCancel.find((task) => task.booking_step === 'recovery').state, 'open')
  assert.equal(afterCancel.find((task) => task.booking_step === 'recovery').is_primary, false)
  assert.ok(afterCancel.filter((task) => ['prepare','outcome'].includes(task.booking_step)).every((task) => task.state==='cancelled'))
  await book(db, 'linked-customer-cancel', cancel, { source: 'portal' })
  assert.deepEqual(await tasksFor(db, opportunityId), afterCancel)
  assert.equal((await tasksFor(db, seller.opportunityId)).length, 1)

  const rebooked = await book(db, 'rebook-explicit', { ...create, opportunityId, scheduledAt: nextSlot(120) }, bookingActor)
  await book(db, 'mark-no-show', { command: 'no_show', id: rebooked.appointment.id, version: 1, outcome: 'Waited 15 minutes' }, bookingActor)
  const missed = (await tasksFor(db, opportunityId)).filter((task) => task.booking_appointment_id===rebooked.appointment.id)
  assert.equal(missed.find((task) => task.booking_step==='outcome').outcome, 'no_show')
  assert.equal(missed.find((task) => task.booking_step==='outcome').notes, 'Waited 15 minutes')
  assert.equal(missed.find((task) => task.booking_step==='recovery').state, 'open')
})

test('Phase 5 booking tasks roll back the reservation and receipt if a task write fails', async (t) => {
  const db = await createFixture()
  t.after(() => db.close())
  await replay(db, manifest)
  const { clientId, opportunityId, taskId } = await seedBookingWork(db)
  await db.exec(`
    CREATE FUNCTION reject_prepare_fixture() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.booking_step='prepare' THEN RAISE EXCEPTION 'fixture_reject_prepare'; END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER reject_prepare_fixture BEFORE INSERT ON crm_tasks FOR EACH ROW EXECUTE FUNCTION reject_prepare_fixture();
  `)
  await assert.rejects(book(db, 'booking-rejects-task', {
    command: 'create', clientId, name: 'Viewing client', scheduledAt: nextSlot(),
  }, bookingActor), /fixture_reject_prepare/)
  const tasks = await tasksFor(db, opportunityId)
  assert.equal(tasks.length, 1)
  assert.equal(tasks[0].id, taskId)
  assert.equal(tasks[0].state, 'open')
  const { rows: [persisted] } = await db.query(`SELECT
    (SELECT count(*)::int FROM appointments) AS appointments,
    (SELECT count(*)::int FROM crm_booking_commands) AS receipts,
    (SELECT count(*)::int FROM crm_booking_outbox) AS outbox`)
  assert.deepEqual(persisted, { appointments: 0, receipts: 0, outbox: 0 })
})

test('Phase 5 PostgreSQL concurrent booking and manual completion keep one primary next action', {
  skip: !process.env.BOOKING_TEST_PG_MODULE || !process.env.BOOKING_TEST_PG_PORT,
}, async (t) => {
  const { Client } = require(process.env.BOOKING_TEST_PG_MODULE)
  const config = { host: '127.0.0.1', port: Number(process.env.BOOKING_TEST_PG_PORT),
    user: require('node:os').userInfo().username, database: 'postgres', connectionTimeoutMillis: 5000,
    statement_timeout: 15000 }
  const bookingDb = new Client(config)
  const manualDb = new Client(config)
  await bookingDb.connect()
  t.after(() => bookingDb.end())
  await manualDb.connect()
  t.after(() => manualDb.end())
  await bookingDb.query(fixtureSql)
  await replay({ exec: (sql) => bookingDb.query(sql) }, manifest)
  const { clientId, opportunityId, taskId } = await seedBookingWork(bookingDb)
  const { rows: [{ pid }] } = await manualDb.query('SELECT pg_backend_pid() AS pid')
  await bookingDb.query('BEGIN')
  await book(bookingDb, 'book-task-wins', {
    command: 'create', clientId, name: 'Viewing client', scheduledAt: nextSlot(),
  }, bookingActor)
  const contender = assert.rejects(work(manualDb, clientId, 'task_complete', {
    taskId, version: 1, nextAction: nextAction('message','Manual replacement'),
  }), /stale_work/)
  try {
    for (let attempt = 0; attempt < 50; attempt++) {
      await bookingDb.query('SELECT pg_stat_clear_snapshot()')
      const { rows } = await bookingDb.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1', [pid])
      if (rows[0]?.wait_event_type === 'Lock') break
      if (attempt === 49) assert.fail('The manual update did not wait for the booking transaction.')
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
  } finally {
    await bookingDb.query('COMMIT')
  }
  await contender
  const tasks = await tasksFor(bookingDb, opportunityId)
  assert.equal(tasks.length, 3)
  assert.equal(tasks.find((task) => task.id === taskId).state, 'completed')
  assert.deepEqual(tasks.filter((task) => task.is_primary && task.state === 'open').map((task) => task.booking_step), ['prepare'])
})

test('Phase 5 booking tasks wait for voice approval and use the canonical WhatsApp client for recovery', async (t) => {
  const db = await createFixture()
  t.after(() => db.close())
  await replay(db, manifest)
  const { clientId, opportunityId, taskId } = await seedBookingWork(db)
  const pending = await book(db, 'voice-pending-booking', {
    command: 'create', clientId, name: 'Viewing client', scheduledAt: nextSlot(),
  }, { source: 'website_voice' })
  assert.equal(pending.appointment.status, 'pending')
  const beforeApproval = await tasksFor(db, opportunityId)
  assert.equal(beforeApproval.length, 1)
  assert.equal(beforeApproval[0].state, 'open')
  await book(db, 'approve-voice-work', { command: 'approve', id: pending.appointment.id, version: 1 }, bookingActor)
  assert.equal((await tasksFor(db, opportunityId)).find((task) => task.id===taskId).state, 'completed')
  await book(db, 'cancel-voice-work', { command: 'cancel', id: pending.appointment.id, version: 2 }, bookingActor)

  const contact = (await db.query(
    "INSERT INTO contacts (business_id,lead_id,phone_number,name) VALUES ($1,$2,'15550000187','Viewing client') RETURNING id",
    [agencyA, clientId],
  )).rows[0]
  await db.query('INSERT INTO whatsapp_appointment_drafts (business_id,contact_id,data) VALUES ($1,$2,$3)',
    [agencyA, contact.id, JSON.stringify({ bookingToken: 'wa-recovery-token' })])
  const rebooked = await book(db, 'wa-recovery-token', {
    command: 'create', contactId: contact.id, name: 'Viewing client', scheduledAt: nextSlot(60),
  }, { source: 'whatsapp' })
  const tasks = await tasksFor(db, opportunityId)
  assert.equal(rebooked.appointment.lead_id, clientId)
  assert.equal(tasks.find((task) => task.booking_step==='recovery').state, 'completed')
  assert.equal(tasks.find((task) => task.booking_appointment_id===rebooked.appointment.id && task.booking_step==='prepare').is_primary, true)
})
