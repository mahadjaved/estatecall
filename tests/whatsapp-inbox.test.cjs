const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { PGlite } = require('@electric-sql/pglite')
const root = resolve(__dirname, '..')
function load(path, mocks = {}, extra = {}) {
  const source = readFileSync(resolve(root, path), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const context = { exports: {}, require: (name) => name in mocks ? mocks[name] : require(name), console, Date, Error, Map, Set, process, AbortController, setTimeout, clearTimeout, ...extra }
  vm.runInNewContext(compiled, context)
  return context.exports
}
const features = () => load('src/lib/whatsapp/message-features.ts')
test('reaction eligibility excludes failed, pending, old and invalid messages', () => {
  const { canReact } = features()
  const now = Date.now()
  const m = { wa_message_id: 'wamid.1', status: 'read', message_type: 'text', timestamp: new Date(now).toISOString() }
  assert.equal(canReact(m, now), true)
  for (const patch of [{ status: 'failed' }, { status: 'pending' }, { wa_message_id: null }, { message_type: 'reaction' }, { timestamp: 'invalid' }, { timestamp: new Date(now - 30 * 86400000).toISOString() }]) assert.equal(canReact({ ...m, ...patch }, now), false)
})
test('Graph sends quoted text, quoted media, reaction and removal payloads', async () => {
  const sent = []
  const graph = load('src/lib/whatsapp/graph.ts', { './types': { GRAPH_API_BASE: 'https://graph.example/v21.0' } }, {
    fetch: async (url, options) => { sent.push(JSON.parse(options.body)); return { ok: true, text: async () => JSON.stringify({ messages: [{ id: 'wamid.sent' }] }) } },
  })
  const creds = { phoneNumberId: 'number', accessToken: 'test' }
  await graph.sendTextMessage(creds, '+1 555', 'Hello', { replyToMessageId: 'wamid.original' })
  await graph.sendMediaMessage(creds, '+1 555', { type: 'image', url: 'https://example.com/photo.jpg' }, { replyToMessageId: 'wamid.original' })
  await graph.sendReactionMessage(creds, '+1 555', 'wamid.original', '👍')
  await graph.sendReactionMessage(creds, '+1 555', 'wamid.original', '')
  assert.equal(sent[0].context.message_id, 'wamid.original')
  assert.equal(sent[1].context.message_id, 'wamid.original')
  assert.equal(sent[2].reaction.emoji, '👍')
  assert.equal(sent[3].reaction.emoji, '')
  assert.equal(sent[2].to, '1555')
})
test('outbound persistence preserves quotes and structured appointment buttons', async () => {
  const rows = [], calls = []
  const send = async (...args) => { calls.push(args); return { ok: true, data: { messages: [{ id: 'wamid.sent' }] }, error: null, errorCode: null } }
  const out = load('src/lib/whatsapp/outbound.ts', {
    './graph': { sendTextMessage: send, sendMediaMessage: send, sendInteractiveButtons: send, splitForWhatsApp: () => ['one', 'two'] },
    './config': { recordConnectionState: async () => {} },
    './store': { recordMessage: async (row) => { rows.push(row); return { id: 'row', ...row } } },
  })
  const cfg = { phone_number_id: 'number', access_token: 'test', business_id: 'business' }
  await out.sendAndRecordText(cfg, { contactId: 'contact', to: '1555', content: 'one two', sender: 'agent', replyToMessageId: 'original' })
  assert.equal(rows[0].replyToMessageId, 'original')
  assert.equal(rows[1].replyToMessageId, undefined)
  await out.sendAndRecordMedia(cfg, { contactId: 'contact', to: '1555', mediaType: 'image', mediaUrl: 'https://example.com/x', sender: 'agent', replyToMessageId: 'original' })
  assert.equal(rows[2].replyToMessageId, 'original')
  assert.equal(calls[2][3].replyToMessageId, 'original')
  await out.sendAndRecordButtons(cfg, { contactId: 'contact', to: '1555', bodyText: 'Confirm?', buttons: [{ id: 'yes', title: 'YES' }] })
  assert.equal(rows[3].interactivePayload.buttons[0].id, 'yes')
})
test('reaction API checks assignment before sending, and never persists a Meta failure', async () => {
  let assigned = 'other', sendOk = true, sends = 0, writes = 0
  const message = { id: 'm', contact_id: 'c', business_id: 'b', business_reaction: null, wa_message_id: 'wamid.1', status: 'sent', message_type: 'text', timestamp: new Date().toISOString() }
  const db = { from(table) {
    const q = { select() { return q }, eq() { return q }, update() { writes++; return q },
      async maybeSingle() { return { data: table === 'messages' ? message : { assigned_to: assigned, phone_number: '1555' } } }, async single() { return { data: message } } }
    return q
  } }
  const route = load('src/app/api/whatsapp/messages/[id]/reaction/route.ts', {
    'next/server': { NextResponse: { json: (body, init) => ({ body, status: init?.status || 200 }) } },
    '@/lib/business/require-role': { requirePermission: async () => ({ businessId: 'b', userId: 'agent', isOwner: false }), isDenied: () => false },
    '@/lib/whatsapp/supabase': { createServiceClient: () => db },
    '@/lib/whatsapp/config': { getConfigByBusinessId: async () => ({ phone_number_id: 'n', access_token: 'test' }) },
    '@/lib/whatsapp/graph': { sendReactionMessage: async () => { sends++; return { ok: sendOk, error: 'Meta refused' } } },
    '@/lib/whatsapp/message-features': features(),
  })
  const request = { json: async () => ({ emoji: '👍' }) }, params = { params: Promise.resolve({ id: 'm' }) }
  assert.equal((await route.POST(request, params)).status, 404)
  assert.equal(sends, 0)
  assigned = 'agent'; sendOk = false
  assert.equal((await route.POST(request, params)).status, 502)
  assert.equal(writes, 0)
  sendOk = true
  assert.equal((await route.POST(request, params)).status, 200)
  assert.equal(writes, 1)
  assert.equal((await route.POST({ json: async () => ({ emoji: 'not-an-emoji' }) }, params)).status, 400)
})
test('additive migration reruns without losing existing messages or quotes', async () => {
  const db = new PGlite()
  try {
    await db.exec("CREATE TABLE messages (id text PRIMARY KEY, content text); INSERT INTO messages VALUES ('old', 'Original transcript');")
    const migration = readFileSync(resolve(root, 'supabase/migrations/zz_whatsapp_message_features.sql'), 'utf8')
    await db.exec(migration)
    await db.exec("UPDATE messages SET reply_to_wa_message_id = 'wamid.original', customer_reaction = '👍', customer_reaction_at = '2026-01-02';")
    await db.exec(migration)
    const { rows } = await db.query('SELECT content, reply_to_wa_message_id, customer_reaction FROM messages')
    assert.deepEqual(rows, [{ content: 'Original transcript', reply_to_wa_message_id: 'wamid.original', customer_reaction: '👍' }])
    // A removal retains event time; an older webhook cannot resurrect it.
    await db.exec("UPDATE messages SET customer_reaction = NULL, customer_reaction_at = '2026-01-03'; UPDATE messages SET customer_reaction = '👍' WHERE customer_reaction_at < '2026-01-02';")
    assert.equal((await db.query('SELECT customer_reaction FROM messages')).rows[0].customer_reaction, null)
  } finally { await db.close() }
})

test('inbound reactions update only the scoped target without reopening chats or invoking automation', async () => {
  const predicates = [], updates = []
  const never = () => { throw new Error('Reaction invoked a conversation or automation operation') }
  const db = { from(table) {
    const q = { select() { return q }, eq(key, value) { predicates.push([table, key, value]); return q },
      update(row) { updates.push(row); return q }, async maybeSingle() { return { data: { id: 'contact' } } },
      async or(value) { assert.match(value, /customer_reaction_at\.lt\./); return { error: null } } }
    return q
  } }
  const inbound = load('src/lib/whatsapp/inbound.ts', {
    './agent': { generateWhatsAppReply: never },
    './config': { getConfigByPhoneNumberId: async () => ({ business_id: 'business' }) },
    './graph': { normalizePhone: (value) => value.replace(/\D/g, '') },
    './outbound': { sendAndRecordText: never, sendAndRecordButtons: never },
    './supabase': { createServiceClient: () => db },
    './store': { isDuplicateInbound: async () => false, upsertContactDetailed: never, recordMessage: never, reopenConversation: never },
    '@/lib/ai/config': { loadAiConfig: never },
    '@/lib/whatsapp/routing': { routeAutomaticTransfer: never },
    '@/lib/flows/engine': { dispatchInboundToFlows: never, dispatchNewContactToFlows: never },
  })
  const result = await inbound.processWebhookPayload({ entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'number' },
    messages: [{ id: 'reaction-event', from: '+1 555', timestamp: '1700000000', type: 'reaction', reaction: { message_id: 'target', emoji: '' } }] } }] }] })
  assert.equal(result.processed, 1)
  assert.equal(result.errors.length, 0)
  assert.equal(updates[0].customer_reaction, null)
  assert.ok(predicates.some(([table, key, value]) => table === 'messages' && key === 'business_id' && value === 'business'))
  assert.ok(predicates.some(([table, key, value]) => table === 'messages' && key === 'contact_id' && value === 'contact'))
  assert.ok(predicates.some(([table, key, value]) => table === 'messages' && key === 'wa_message_id' && value === 'target'))
})

test('transcript fetch returns newest page chronologically with a stable older-history cursor', async () => {
  const orders = [], filters = []
  const messages = [3,2,1].map((i) => ({ id: '00000000-0000-0000-0000-00000000000'+i, timestamp: '2026-01-0'+i+'T00:00:00.000Z' }))
  const db = { from(table) {
    const q = { select() { return q }, eq(key, value) { filters.push([table,key,value]); return q }, limit(value) { if(table==='messages') assert.equal(value,3); return q },
      order(key, options) { orders.push([key,options.ascending]); return q },
      async maybeSingle() { return { data: { unread_count:0, assigned_to:'agent' } } },
      then(resolve) { return Promise.resolve({data:messages,error:null}).then(resolve) } }
    return q
  } }
  const route = load('src/app/api/whatsapp/conversations/[id]/route.ts', {
    'next/server': { NextResponse: { json: (body, init) => ({body,status:init?.status||200}) } },
    '@/lib/business/require-role': { requirePermission: async () => ({businessId:'business',userId:'agent',isOwner:false,permissions:{whatsapp:'view'}}),isDenied:()=>false },
    '@/lib/whatsapp/supabase': {createServiceClient:()=>db},
  })
  const result=await route.GET({nextUrl:new URL('http://localhost?limit=2')},{params:Promise.resolve({id:'contact'})})
  assert.equal(result.status,200)
  assert.equal(result.body.messages[0].id,messages[1].id)
  assert.equal(result.body.messages[1].id,messages[0].id)
  assert.equal(result.body.nextCursor,messages[1].timestamp+'|'+messages[1].id)
  assert.deepEqual(orders,[['timestamp',false],['id',false]])
  assert.ok(filters.some(([table,key,value])=>table==='messages'&&key==='business_id'&&value==='business'))
})

test('quoted send rejects a target outside the conversation before changing state or contacting Meta', async () => {
  const filters = []
  const contactId = '00000000-0000-0000-0000-000000000001'
  const never = () => { throw new Error('Invalid reply changed state or sent a message') }
  const db = { from(table) {
    const q = { select() { return q }, eq(key, value) { filters.push([table, key, value]); return q }, limit() { return q },
      update: never, async maybeSingle() { return { data: table === 'contacts' ? { id: contactId, phone_number: '1555', status: 'open' } : null } } }
    return q
  } }
  const route = load('src/app/api/whatsapp/send/route.ts', {
    'next/server': { NextResponse: { json: (body, init) => ({body,status:init?.status||200}) } },
    '@/lib/business/require-role': { requirePermission: async () => ({ businessId: 'business', userId: 'owner', isOwner: true }), isDenied: () => false },
    '@/lib/whatsapp/supabase': { createServiceClient: () => db },
    '@/lib/whatsapp/config': { ensureConfigRow: never },
    '@/lib/whatsapp/graph': {}, '@/lib/whatsapp/outbound': { sendAndRecordText: never },
    '@/lib/whatsapp/store': {}, '@/lib/flows/engine': {},
  })
  const result = await route.POST({ json: async () => ({ contactId, content: 'Reply', replyToMessageId: 'other-conversation' }) })
  assert.equal(result.status, 400)
  assert.ok(filters.some(([table, key, value]) => table === 'messages' && key === 'business_id' && value === 'business'))
  assert.ok(filters.some(([table, key, value]) => table === 'messages' && key === 'contact_id' && value === contactId))
  assert.equal((await route.POST({ json: async () => null })).status, 400)
  assert.equal((await route.POST({ json: async () => ({ content: 123 }) })).status, 400)
})
