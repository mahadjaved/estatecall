const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const vm = require('node:vm')
const { randomUUID } = require('node:crypto')
const ts = require('typescript')
const { PGlite } = require('@electric-sql/pglite')

const root = resolve(__dirname, '..')
const migration = readFileSync(resolve(root, 'supabase/migrations/repair_whatsapp_appointment_drafts.sql'), 'utf8')
const original = readFileSync(resolve(root, 'supabase/migrations/add_whatsapp_appointment_drafts.sql'), 'utf8')
const business = '00000000-0000-0000-0000-000000000001'
const contact = '00000000-0000-0000-0000-000000000002'
const upsert = `INSERT INTO public.whatsapp_appointment_drafts (business_id, contact_id, data)
 VALUES ($1, $2, $3) ON CONFLICT (business_id, contact_id)
 DO UPDATE SET data = EXCLUDED.data RETURNING id, data`

for (const schema of ['legacy', 'current']) {
  test(`repair supports ${schema} schema, reruns, and service-role replacement`, async () => {
    const db = new PGlite()
    try {
      await db.exec(`CREATE ROLE service_role NOLOGIN BYPASSRLS;
        CREATE ROLE authenticated; CREATE ROLE anon;
        CREATE SCHEMA auth;
        CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
        CREATE TABLE businesses (id uuid PRIMARY KEY, user_id uuid);
        CREATE TABLE contacts (id uuid PRIMARY KEY);
        INSERT INTO businesses VALUES ('${business}', NULL);
        INSERT INTO contacts VALUES ('${contact}');`)
      // The original installed schema had no composite unique index.
      const sql = schema === 'legacy'
        ? original.replace(/-- There can be only one active draft[\s\S]*?(?=ALTER TABLE)/, '')
        : original
      await db.exec(sql)
      await db.exec('SET ROLE service_role')
      await assert.rejects(db.query('SELECT * FROM whatsapp_appointment_drafts'), { code: '42501' })
      await db.exec('RESET ROLE')
      if (schema === 'legacy') {
        await assert.rejects(db.query(upsert, [business, contact, '{}']), { code: '42P10' })
        await db.exec(`INSERT INTO whatsapp_appointment_drafts (business_id, contact_id, data, created_at)
          VALUES ('${business}', '${contact}', '{"version":1}', '2026-01-01'),
                 ('${business}', '${contact}', '{"version":2}', '2026-01-02');`)
      }
      await db.exec(migration)
      await db.exec(migration)
      if (schema === 'legacy') {
        const { rows } = await db.query('SELECT data FROM whatsapp_appointment_drafts')
        assert.deepEqual(rows, [{ data: { version: 2 } }])
      }
      await db.exec('SET ROLE service_role')
      const first = await db.query(upsert, [business, contact, '{"version":3}'])
      const second = await db.query(upsert, [business, contact, '{"version":4}'])
      assert.equal(first.rows[0].id, second.rows[0].id)
      assert.deepEqual(second.rows[0].data, { version: 4 })
      assert.equal((await db.query('SELECT * FROM whatsapp_appointment_drafts')).rows.length, 1)
      await db.exec('DELETE FROM whatsapp_appointment_drafts')
      assert.equal((await db.query('SELECT * FROM whatsapp_appointment_drafts')).rows.length, 0)
    } finally {
      await db.close()
    }
  })
}

// Exercise the actual private persistence function without adding a production
// export or calling external AI, WhatsApp, or Supabase services.
function loadStoreDraft(client) {
  const source = readFileSync(resolve(root, 'src/lib/whatsapp/inbound.ts'), 'utf8')
  const compiled = ts.transpileModule(source + '\nexport { storeDraft };', {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const context = { exports: {}, require: () => ({ createServiceClient: () => client }),
    console: { error: () => {} }, Date, Error }
  vm.runInNewContext(compiled, context)
  return context.exports.storeDraft
}

test('draft writer uses atomic conflict key and reports successful persistence', async () => {
  const store = loadStoreDraft({ from(table) {
    assert.equal(table, 'whatsapp_appointment_drafts')
    return { async upsert(row, options) {
      assert.equal(options.onConflict, 'business_id,contact_id')
      assert.equal(row.business_id, business)
      assert.equal(row.contact_id, contact)
      assert.equal(row.data.lead_name, 'Test')
      return { error: null }
    } }
  } })
  assert.equal((await store(business, contact, { lead_name: 'Test' })).ok, true)
})

for (const code of ['42P10', '42501', 'PGRST205']) {
  test(`draft writer fails closed and preserves ${code}`, async () => {
    const store = loadStoreDraft({ from: () => ({ upsert: async () => ({ error: { code, message: 'test error' } }) }) })
    const result = await store(business, contact, {})
    assert.equal(result.ok, false)
    assert.equal(result.error, `[${code}] test error`)
  })
}

test('missing client and thrown network errors are failures', async () => {
  assert.equal((await loadStoreDraft(null)(business, contact, {})).ok, false)
  const store = loadStoreDraft({ from() { throw new Error('network unavailable') } })
  assert.equal((await store(business, contact, {})).error, 'network unavailable')
})

for (const saveFails of [false, true]) {
  test(`inbound sends ${saveFails ? 'warning without buttons on save failure' : 'buttons only after saving'}`, async () => {
    const events = []
    const client = { from() {
      const query = {
        select() { return this }, eq() { return this }, order() { return this },
        limit() { return this }, gte() { return this }, lte() { return this },
        maybeSingle: async () => ({ data: null, error: null }),
        insert: async () => ({ error: null }),
        upsert: async () => {
          events.push('save')
          return { error: saveFails ? { code: '42P10', message: 'missing conflict key' } : null }
        },
      }
      return query
    } }
    const mocks = {
      randomUUID,
      createServiceClient: () => client,
      normalizePhone: value => value,
      isDuplicateInbound: async () => false,
      upsertContactDetailed: async () => ({ created: false, contact: {
        id: contact, status: 'open', bot_status: 'active', last_inbound_at: '2026-01-01',
      } }),
      recordInboundMessage: async () => ({ message: { id: 'inbound' }, inserted: true }),
      resolveClient: async () => ({ lead_id: 'linked-client' }),
      incrementAiReplyCount: async () => {},
      dispatchInboundToFlows: async () => ({ consumed: false }),
      loadAiConfig: async () => null,
      generateWhatsAppReply: async () => ({ text: 'Please confirm', bookingData: {
        lead_name: 'Test', preferred_time: '2027-01-01T12:00:00Z',
      } }),
      sendAndRecordText: async (_config, payload) => { events.push(payload.content); return { ok: true } },
      sendAndRecordButtons: async (_config, { buttons }) => {
        assert.match(buttons[0].id, /^appointment_confirm_yes:[\w-]{36}$/)
        assert.equal(buttons[1].id, buttons[0].id.replace('_yes:', '_no:'))
        events.push('buttons')
        return { ok: true }
      },
    }
    const source = readFileSync(resolve(root, 'src/lib/whatsapp/inbound.ts'), 'utf8')
    const compiled = ts.transpileModule(source + '\nexport { handleMessage };', {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText
    const context = { exports: {}, require: () => mocks, console: { error() {}, log() {} }, Date, Error }
    vm.runInNewContext(compiled, context)
    const summary = { received: 0, processed: 0, duplicates: 0, replies: 0, flowRuns: 0, statuses: 0, errors: [] }
    await context.exports.handleMessage({ business_id: business, is_active: true, auto_reply: true }, {}, {
      id: 'test-message', from: '15555550100', type: 'text', text: { body: 'Book tomorrow' },
    }, summary)
    assert.equal(events[0], 'save')
    assert.equal(events.length, 2)
    if (saveFails) {
      assert.match(events[1], /couldn't prepare the appointment confirmation/)
      assert.match(summary.errors[0], /42P10/)
    } else {
      assert.equal(events[1], 'buttons')
      assert.equal(summary.errors.length, 0)
    }
  })
}
