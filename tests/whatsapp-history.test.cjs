const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { PGlite } = require('@electric-sql/pglite')

const source = readFileSync(resolve(__dirname, '../src/app/api/whatsapp/conversations/[id]/route.ts'), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
const timestamp = '2026-12-10T00:00:00.123456+00:00'
const messages = Array.from({ length: 501 }, (_, index) => ({
  id: '00000000-0000-0000-0000-' + String(index + 1).padStart(12, '0'),
  timestamp,
}))

function historyRoute({ assignedTo = 'agent', permission = 'full' } = {}) {
  let reads = 0
  let marks = 0
  const client = {
    from(table) {
      const filters = new Map()
      const orders = []
      let limit
      let before
      let marking = false
      return {
        select() { return this },
        eq(column, value) { filters.set(column, value); return this },
        is(column, value) { filters.set(column, value); return this },
        limit(value) { limit = value; return this },
        order(column, { ascending }) { orders.push([column, ascending]); return this },
        update() { marking = true; return this },
        or(value) {
          const match = /^timestamp\.lt\."([^"]+)",and\(timestamp\.eq\."([^"]+)",id\.lt\.([0-9a-f-]+)\)$/.exec(value)
          assert.ok(match, value)
          assert.equal(match[1], match[2])
          before = { timestamp: match[1], id: match[3] }
          return this
        },
        async maybeSingle() {
          assert.equal(table, 'contacts')
          assert.equal(filters.get('business_id'), 'business')
          if (marking) {
            marks += 1
            assert.equal(filters.get('assigned_to'), 'agent')
            assert.equal(filters.get('unread_count'), 1)
            return { data: { id: 'contact' } }
          }
          return { data: { assigned_to: assignedTo, unread_count: 1 } }
        },
        then(accept) {
          reads += 1
          assert.equal(table, 'messages')
          assert.equal(filters.get('business_id'), 'business')
          assert.equal(filters.get('contact_id'), 'contact')
          assert.deepEqual(orders, [['timestamp', false], ['id', false]])
          const eligible = before
            ? messages.filter((row) => row.timestamp < before.timestamp || (row.timestamp === before.timestamp && row.id < before.id))
            : messages
          accept({ data: eligible.slice().reverse().slice(0, limit) })
        },
      }
    },
  }
  const deps = {
    'next/server': { NextResponse: { json: (data, init) => ({ data, status: init?.status ?? 200 }) } },
    '@/lib/business/require-role': {
      requirePermission: async () => ({
        businessId: 'business', userId: 'agent', isOwner: false, permissions: { whatsapp: permission },
      }),
      isDenied: () => false,
    },
    '@/lib/whatsapp/supabase': { createServiceClient: () => client },
  }
  const context = { exports: {}, require: (name) => deps[name] }
  vm.runInNewContext(compiled, context)
  return {
    get: (query = {}) => context.exports.GET(
      { nextUrl: { searchParams: new URLSearchParams(query) } },
      { params: Promise.resolve({ id: 'contact' }) },
    ),
    counts: () => [reads, marks],
  }
}

test('opens on the newest messages and pages through tied timestamps exactly once', async () => {
  const route = historyRoute()
  const latest = (await route.get()).data
  assert.deepEqual(latest.messages.map((message) => message.id), messages.slice(301).map((message) => message.id))
  const middle = (await route.get({ before: latest.nextCursor })).data
  const first = (await route.get({ before: middle.nextCursor })).data
  assert.deepEqual(
    [...first.messages, ...middle.messages, ...latest.messages].map((message) => message.id),
    messages.map((message) => message.id),
  )
  assert.equal(first.nextCursor, null)
  assert.deepEqual(route.counts(), [3, 1])
})

test('rejects invalid cursors and hides history from unassigned agents', async () => {
  const route = historyRoute()
  assert.equal((await route.get({ before: 'bad' })).status, 400)
  assert.equal((await route.get({ limit: '-1' })).status, 400)
  assert.deepEqual(route.counts(), [0, 0])
  const other = historyRoute({ assignedTo: 'other-agent' })
  assert.equal((await other.get()).status, 404)
  assert.deepEqual(other.counts(), [0, 0])
})

test('view permission leaves unread state intact', async () => {
  const route = historyRoute({ permission: 'view' })
  assert.equal((await route.get()).data.contact.unread_count, 1)
  assert.deepEqual(route.counts(), [1, 0])
})

test('early receipts survive the outbound insert and late receipts cannot regress delivery', async () => {
  const db = new PGlite()
  const business = '00000000-0000-0000-0000-000000000001'
  const other = '00000000-0000-0000-0000-000000000002'
  try {
    await db.exec(`
      CREATE ROLE service_role BYPASSRLS;
      CREATE ROLE authenticated;
      CREATE ROLE anon;
      CREATE TABLE businesses (id uuid PRIMARY KEY);
      CREATE TABLE messages (business_id uuid, wa_message_id text, sender text, status text, error_message text);
      INSERT INTO businesses VALUES ('${business}'), ('${other}');
      GRANT SELECT, INSERT, UPDATE ON messages TO service_role;
    `)
    const sql = readFileSync(resolve(__dirname, '../supabase/migrations/add_whatsapp_delivery_receipts.sql'), 'utf8')
    await db.exec(sql)
    await db.exec(sql)
    await db.exec('SET ROLE service_role')
    const receipt = (status, error = null) => db.query(
      'SELECT record_whatsapp_delivery_receipt($1, $2, $3, $4)', [business, 'provider-id', status, error],
    )
    await receipt('read')
    await db.query(`
      INSERT INTO messages (business_id, wa_message_id, sender, status)
      VALUES ($1, 'provider-id', 'agent', 'sent'), ($2, 'provider-id', 'agent', 'sent')
    `, [business, other])
    await receipt('failed', 'Late error')
    await receipt('delivered')
    const { rows } = await db.query('SELECT status, error_message FROM messages ORDER BY business_id')
    assert.deepEqual(rows, [{ status: 'read', error_message: null }, { status: 'sent', error_message: null }])
    await db.exec('SET ROLE authenticated')
    await assert.rejects(receipt('sent'), { code: '42501' })
  } finally {
    await db.close()
  }
})

test('a send request ID permits one claim per business and keeps the claim service-only', async () => {
  const db = new PGlite()
  const business = '00000000-0000-0000-0000-000000000001'
  const otherBusiness = '00000000-0000-0000-0000-000000000002'
  const contact = '00000000-0000-0000-0000-000000000003'
  const user = '00000000-0000-0000-0000-000000000004'
  const request = '00000000-0000-0000-0000-000000000005'
  try {
    await db.exec(`
      CREATE ROLE service_role BYPASSRLS;
      CREATE ROLE authenticated;
      CREATE ROLE anon;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE TABLE businesses (id uuid PRIMARY KEY);
      CREATE TABLE contacts (id uuid PRIMARY KEY);
      INSERT INTO auth.users VALUES ('${user}');
      INSERT INTO businesses VALUES ('${business}'), ('${otherBusiness}');
      INSERT INTO contacts VALUES ('${contact}');
    `)
    const sql = readFileSync(resolve(__dirname, '../supabase/migrations/add_whatsapp_send_attempts.sql'), 'utf8')
    await db.exec(sql)
    await db.exec(sql)
    await db.exec('SET ROLE service_role')
    const claim = (tenant) => db.query(`
      INSERT INTO whatsapp_send_attempts (business_id, contact_id, user_id, request_id, fingerprint)
      VALUES ($1, $2, $3, $4, 'same payload')
      ON CONFLICT (business_id, request_id) DO NOTHING RETURNING http_status
    `, [tenant, contact, user, request])
    assert.deepEqual((await claim(business)).rows, [{ http_status: null }])
    assert.deepEqual((await claim(business)).rows, [])
    assert.deepEqual((await claim(otherBusiness)).rows, [{ http_status: null }])
    await db.exec('SET ROLE authenticated')
    await assert.rejects(claim(business), { code: '42501' })
  } finally {
    await db.close()
  }
})

test('deploy-wide WhatsApp credentials are bound to an explicit business or a single-business install', async () => {
  const configSource = readFileSync(resolve(__dirname, '../src/lib/whatsapp/config.ts'), 'utf8')
  const configCode = ts.transpileModule(configSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const env = { WHATSAPP_PHONE_NUMBER_ID: '1234', WHATSAPP_ACCESS_TOKEN: 'env-token' }
  let businesses = [{ id: 'first' }, { id: 'second' }]
  const client = { from(table) {
    assert.equal(table, 'businesses')
    return {
      select() { return this },
      eq(_column, id) { return { maybeSingle: async () => ({ data: businesses.find((row) => row.id === id) }) } },
      limit: async () => ({ data: businesses }),
    }
  } }
  const context = { exports: {}, process: { env }, require: (name) => name === './secrets'
    ? { decryptWhatsappSecret: (value) => value ?? null }
    : { createServiceClient: () => client } }
  vm.runInNewContext(configCode, context)
  const { mergeWithEnv } = context.exports
  assert.equal((await mergeWithEnv(null, 'first')).access_token, null)
  env.WHATSAPP_BUSINESS_ID = 'second'
  assert.equal((await mergeWithEnv(null, 'first')).access_token, null)
  assert.equal((await mergeWithEnv(null, 'second')).access_token, 'env-token')
  assert.equal((await mergeWithEnv({ phone_number_id: '5678' }, 'second')).access_token, null)
  delete env.WHATSAPP_BUSINESS_ID
  businesses = [{ id: 'first' }]
  assert.equal((await mergeWithEnv(null, 'first')).access_token, 'env-token')
})

test('waiting queue ignores failed sends and late inbound timestamps', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      CREATE TABLE contacts (
        id text PRIMARY KEY, business_id text, status text, last_inbound_at timestamptz,
        last_message_at timestamptz, unread_count integer DEFAULT 0
      );
      CREATE TABLE messages (
        contact_id text, business_id text, sender text, status text, timestamp timestamptz
      );
      INSERT INTO contacts (id, business_id, status) VALUES ('contact', 'business', 'open');
    `)
    const sql = readFileSync(resolve(__dirname, '../supabase/migrations/add_whatsapp_inbox_queues.sql'), 'utf8')
    await db.exec(sql)
    await db.exec(sql)
    await db.exec(`
      INSERT INTO messages VALUES
        ('contact', 'business', 'user', 'delivered', '2026-12-10 12:00Z'),
        ('contact', 'business', 'user', 'delivered', '2026-12-10 11:00Z'),
        ('contact', 'business', 'agent', 'failed', '2026-12-10 13:00Z');
    `)
    const queue = async () => (await db.query('SELECT whatsapp_waiting_since FROM contacts')).rows[0].whatsapp_waiting_since
    assert.equal((await queue()).toISOString(), '2026-12-10T12:00:00.000Z')
    await db.exec("UPDATE messages SET status = 'delivered' WHERE sender = 'agent'")
    assert.equal(await queue(), null)
    await db.exec(`
      INSERT INTO messages VALUES ('contact', 'business', 'user', 'delivered', '2026-12-10 14:00Z')
    `)
    assert.equal((await queue()).toISOString(), '2026-12-10T14:00:00.000Z')
    await db.exec("UPDATE contacts SET status = 'closed'")
    assert.equal(await queue(), null)
  } finally {
    await db.close()
  }
})

test('WhatsApp IDs resolve without a phone and attach to an unambiguous legacy contact', async () => {
  const db = new PGlite()
  const business = '00000000-0000-0000-0000-000000000001'
  const other = '00000000-0000-0000-0000-000000000002'
  try {
    await db.exec(`
      CREATE ROLE service_role BYPASSRLS;
      CREATE TABLE contacts (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, business_id uuid,
        phone_number text NOT NULL, name text, UNIQUE (business_id, phone_number));
      INSERT INTO contacts (business_id, phone_number, name) VALUES ('${business}', '15555550101', 'Legacy');
    `)
    const sql = readFileSync(resolve(__dirname, '../supabase/migrations/add_whatsapp_contact_identity.sql'), 'utf8')
    await db.exec(sql)
    await db.exec(sql)
    const identify = async (tenant, phone, id) => (await db.query(
      'SELECT resolve_whatsapp_contact($1, $2, $3, NULL, NULL) AS result', [tenant, phone, id],
    )).rows[0].result
    const legacy = await identify(business, '15555550101', 'US.100')
    assert.equal(legacy.created, false)
    assert.equal(legacy.contact.name, 'Legacy')
    assert.equal((await identify(business, null, 'US.100')).contact.id, legacy.contact.id)
    const phoneLess = await identify(business, null, 'US.101')
    assert.equal(phoneLess.created, true)
    assert.equal(phoneLess.contact.phone_number, null)
    assert.equal((await identify(business, '15555550101', 'US.101')).contact, null)
    assert.notEqual((await identify(other, null, 'US.100')).contact.id, legacy.contact.id)
  } finally {
    await db.close()
  }
})

test('credential encryption authenticates ciphertext and reads legacy plaintext', () => {
  const source = readFileSync(resolve(__dirname, '../src/lib/whatsapp/secrets.ts'), 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const env = { WHATSAPP_CREDENTIAL_KEY: Buffer.alloc(32, 5).toString('base64') }
  const context = { exports: {}, require, Buffer, process: { env } }
  vm.runInNewContext(compiled, context)
  const { encryptWhatsappSecret, decryptWhatsappSecret } = context.exports
  const saved = encryptWhatsappSecret('private token')
  assert.notEqual(saved, encryptWhatsappSecret('private token'))
  assert.equal(decryptWhatsappSecret(saved), 'private token')
  assert.equal(decryptWhatsappSecret('legacy token'), 'legacy token')
  env.WHATSAPP_CREDENTIAL_KEY = Buffer.alloc(32, 7).toString('base64')
  assert.throws(() => decryptWhatsappSecret(saved))
})

test('approved template parameters validate and render by component and locale', () => {
  const source = readFileSync(resolve(__dirname, '../src/lib/whatsapp/templates.ts'), 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const context = { exports: {}, URL }
  vm.runInNewContext(compiled, context)
  const { customerWindowEnds, templateComponents, renderTemplate } = context.exports
  const template = { components: [
    { type: 'HEADER', format: 'IMAGE' },
    { type: 'BODY', text: 'Hello {{customer}}' },
    { type: 'BUTTONS', buttons: [{ type: 'URL', url: 'https://example.com/{{1}}' }] },
  ] }
  const values = { 'header:media': 'https://example.com/house.jpg', 'body:customer': 'Sam', 'button:0': 'property' }
  const components = templateComponents(template, values)
  assert.equal(components[1].parameters[0].parameter_name, 'customer')
  assert.equal(components[2].index, '0')
  assert.equal(renderTemplate(template, values), 'Hello Sam')
  assert.equal(templateComponents(template, { ...values, 'header:media': 'http://example.com/house.jpg' }), null)
  assert.equal(templateComponents(template, { ...values, 'button:0': ' ' }), null)
  assert.equal(customerWindowEnds('2026-12-10T12:00:00Z'), Date.parse('2026-12-11T12:00:00Z'))
})

test('a reaction can arrive before its target, be removed, and reject an older replay', async () => {
  const db = new PGlite()
  const business = '00000000-0000-0000-0000-000000000001'
  const contact = '00000000-0000-0000-0000-000000000002'
  try {
    await db.exec(`
      CREATE ROLE service_role BYPASSRLS;
      CREATE ROLE authenticated;
      CREATE ROLE anon;
      CREATE TABLE businesses (id uuid PRIMARY KEY);
      CREATE TABLE contacts (id uuid PRIMARY KEY);
      CREATE TABLE messages (business_id uuid, contact_id uuid, wa_message_id text);
      INSERT INTO businesses VALUES ('${business}');
      INSERT INTO contacts VALUES ('${contact}');
    `)
    const sql = readFileSync(resolve(__dirname, '../supabase/migrations/add_whatsapp_reactions.sql'), 'utf8')
    await db.exec(sql)
    await db.exec(sql)
    const react = (emoji, date, id) => db.query(
      "SELECT record_whatsapp_reaction($1, $2, 'parent', 'customer', $3, $4, $5)",
      [business, contact, emoji, date, id],
    )
    await react('👍', '2026-12-10 12:00Z', 'one')
    await react('', '2026-12-10 12:01Z', 'two')
    await react('👍', '2026-12-10 12:00Z', 'one')
    const current = () => db.query('SELECT emoji FROM whatsapp_message_reactions')
    assert.deepEqual((await current()).rows, [{ emoji: '' }])
    await db.query("INSERT INTO messages VALUES ($1, $2, 'parent')", [business, contact])
    await db.exec('DELETE FROM messages')
    assert.deepEqual((await current()).rows, [])
  } finally {
    await db.close()
  }
})
