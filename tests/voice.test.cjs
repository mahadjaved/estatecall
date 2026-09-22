const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve, dirname } = require('node:path')
const ts = require('typescript')
const { PGlite } = require('@electric-sql/pglite')
const root = resolve(__dirname, '..')
function loader(stubs = {}, globals = {}) {
  const cache = new Map()
  function load(path) {
    const full = resolve(root, path)
    if (cache.has(full)) return cache.get(full).exports
    const module = { exports: {} }; cache.set(full, module)
    const js = ts.transpileModule(readFileSync(full, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
    function req(name) {
      if (name in stubs) return stubs[name]
      if (name.startsWith('@/')) return load(`src/${name.slice(2)}.ts`)
      if (name.startsWith('.')) return load(resolve(dirname(full), `${name}.ts`))
      return require(name)
    }
    new Function('require', 'module', 'exports', ...Object.keys(globals), js)(req, module, module.exports, ...Object.values(globals))
    return module.exports
  }
  return load
}
const schema = loader()('src/lib/voice/schema.ts')
const base = { businessId: 'b', provider: 'google', model: 'shared-model', apiKey: 'shared-key', systemPrompt: 'shared prompt', temperature: 0.7, useKnowledgeBase: true, isActive: true }

test('overrides preserve false/zero and inherit omitted fields without leaking secrets', async () => {
  const config = loader({ '@/lib/ai/config': { loadAiConfig: async () => base }, '@/lib/whatsapp/supabase': {} })('src/lib/voice/config.ts')
  const row = { business_id: 'b', api_key: 'dograh-key', bridge_key: 'bridge', override_api_key: null, overrides: { temperature: 0, use_knowledge_base: false } }
  const result = await config.effectiveVoiceConfig(row)
  assert.equal(result.temperature, 0); assert.equal(result.useKnowledgeBase, false)
  assert.equal(result.model, base.model); assert.equal(result.apiKey, base.apiKey)
  assert.equal((await config.effectiveVoiceConfig({ ...row, overrides: { provider: 'anthropic' } })).apiKey, null)
  const publicRow = config.publicVoiceConfig(row)
  for (const key of ['api_key', 'bridge_key', 'override_api_key']) assert.equal(key in publicRow, false)
})
test('validation blocks mass assignment, invalid phone and untrusted service origins', () => {
  assert.throws(() => schema.voicePatchSchema.parse({ business_id: 'another-business' }))
  assert.throws(() => schema.callRequestSchema.parse({ phone_number: '555-1212', request_id: crypto.randomUUID() }))
  for (const url of ['http://localhost', 'https://127.0.0.1', 'https://api.dograh.com.evil.test', 'https://user:pass@api.dograh.com', 'https://api.dograh.com/path']) assert.throws(() => schema.trustedDograhOrigin(url))
  assert.equal(schema.trustedDograhOrigin('https://api.dograh.com'), 'https://api.dograh.com')
  assert.throws(() => schema.trustedWidgetUrl('https://evil.test/dograh-widget.js'))
  assert.throws(() => schema.trustedWidgetUrl('https://app.dograh.com/other.js'))
})
test('Anthropic adapter preserves multiple tool calls and results', () => {
  const { anthropicBody } = loader()('src/lib/voice/completions.ts')
  const body = anthropicBody({ ...base, provider: 'anthropic' }, { messages: [
    { role: 'system', content: 'Business context' }, { role: 'user', content: 'Find a home' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'a', function: { name: 'search', arguments: '{"city":"Boston"}' } }, { id: 'b', function: { name: 'hours', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'a', content: 'results' }, { role: 'tool', tool_call_id: 'b', content: '9-5' },
  ], tools: [{ type: 'function', function: { name: 'search', parameters: { type: 'object' } } }], tool_choice: 'required' })
  assert.equal(body.system, 'Business context')
  assert.equal(body.messages[1].content[0].input.city, 'Boston')
  assert.equal(body.messages[2].content.length, 2)
  assert.equal(body.messages[2].content[1].tool_use_id, 'b')
  assert.equal(body.tool_choice.type, 'any')
})
test('Anthropic SSE survives byte boundaries and preserves tool argument fragments', async () => {
  const { anthropicStream } = loader()('src/lib/voice/completions.ts')
  const events = [
    { type: 'message_start', message: { id: 'msg-1' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Café' } },
    { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tool-1', name: 'end_call' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"reason":"done"}' } },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' } }, { type: 'message_stop' },
  ]
  const bytes = new TextEncoder().encode(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''))
  const stream = new ReadableStream({ start(c) { for (const b of bytes) c.enqueue(new Uint8Array([b])); c.close() } })
  const text = await new Response(stream.pipeThrough(anthropicStream('claude'))).text()
  const chunks = text.split('\n\n').filter(Boolean).map(s => s.slice(6))
  assert.equal(chunks.at(-1), '[DONE]')
  const data = chunks.slice(0, -1).map(JSON.parse)
  assert.equal(data[1].choices[0].delta.content, 'Café')
  assert.equal(data[2].choices[0].delta.tool_calls[0].function.name, 'end_call')
  assert.equal(data[3].choices[0].delta.tool_calls[0].function.arguments, '{"reason":"done"}')
  assert.equal(data[4].choices[0].finish_reason, 'tool_calls')
})
test('Anthropic SSE handles CRLF delimiters split across chunks', async () => {
  const { anthropicStream } = loader()('src/lib/voice/completions.ts')
  const events = [
    { type: 'message_start', message: { id: 'msg-1' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Café' } },
    { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tool-1', name: 'end_call' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"reason":"done"}' } },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' } }, { type: 'message_stop' },
  ]
  const bytes = new TextEncoder().encode(events.map(e => `event: ${e.type}\r\ndata: ${JSON.stringify(e)}\r\n\r\n`).join(''))
  const stream = new ReadableStream({ start(c) { for (const b of bytes) c.enqueue(new Uint8Array([b])); c.close() } })
  const text = await new Response(stream.pipeThrough(anthropicStream('claude'))).text()
  const chunks = text.split('\n\n').filter(Boolean).map(s => s.slice(6))
  assert.equal(chunks.at(-1), '[DONE]')
  const data = chunks.slice(0, -1).map(JSON.parse)
  assert.equal(data[1].choices[0].delta.content, 'Café')
  assert.equal(data[2].choices[0].delta.tool_calls[0].function.name, 'end_call')
  assert.equal(data[3].choices[0].delta.tool_calls[0].function.arguments, '{"reason":"done"}')
  assert.equal(data[4].choices[0].finish_reason, 'tool_calls')
})
test('provider proxy uses effective credentials/settings and forwards the voice tool protocol', async () => {
  let sent
  const { voiceCompletion } = loader({}, { fetch: async (url, options) => { sent = { url, ...options }; return Response.json({ choices: [{ message: { content: 'ok' } }] }) } })('src/lib/voice/completions.ts')
  await voiceCompletion(base, { model: 'untrusted', temperature: 2, messages: [{ role: 'user', content: 'Hello' }], tools: [{ type: 'function', function: { name: 'end_call' } }], stream: false }, new AbortController().signal)
  assert.match(sent.url, /generativelanguage.googleapis.com/)
  assert.equal(sent.headers.Authorization, 'Bearer shared-key')
  const payload = JSON.parse(sent.body)
  assert.equal(payload.model, 'shared-model'); assert.equal(payload.temperature, 0.7)
  assert.equal(payload.tools[0].function.name, 'end_call')
})
test('voice migration enforces secrets access, tenant request uniqueness, and callback idempotency', async () => {
  const db = new PGlite()
  try {
    await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE TABLE businesses (id uuid PRIMARY KEY); CREATE TABLE leads (id uuid PRIMARY KEY);')
    const migration = readFileSync(resolve(root, 'supabase/migrations/add_dograh_voice.sql'), 'utf8')
    await db.exec(migration); await db.exec(migration)
    const a = crypto.randomUUID(), b = crypto.randomUUID(), request = crypto.randomUUID()
    await db.query('INSERT INTO businesses VALUES ($1), ($2)', [a, b])
    await db.exec('SET ROLE authenticated')
    await assert.rejects(db.query('SELECT bridge_key FROM voice_configs'), { code: '42501' })
    await assert.rejects(db.query('SELECT * FROM voice_calls'), { code: '42501' })
    await db.exec('RESET ROLE; SET ROLE service_role')
    await db.query('INSERT INTO voice_calls (business_id, request_id) VALUES ($1, $2)', [a, request])
    await assert.rejects(db.query('INSERT INTO voice_calls (business_id, request_id) VALUES ($1, $2)', [a, request]), { code: '23505' })
    await db.query('INSERT INTO voice_calls (business_id, request_id) VALUES ($1, $2)', [b, request])
    const upsert = "INSERT INTO voice_calls (business_id, workflow_run_id, status) VALUES ($1, '123', 'completed') ON CONFLICT (business_id, workflow_run_id) DO UPDATE SET status = excluded.status RETURNING id"
    const first = await db.query(upsert, [a]); const second = await db.query(upsert, [a])
    assert.equal(first.rows[0].id, second.rows[0].id)
  } finally { await db.close() }
})
test('outbound routes deny unprivileged callers before touching configuration or dialing', async () => {
  let touched = false
  const route = loader({
    '@/lib/business/require-role': { requirePermission: async () => ({ response: Response.json({ error: 'Forbidden' }, { status: 403 }) }), isDenied: () => true },
    '@/lib/voice/config': { loadVoiceConfig: async () => { touched = true } },
    '@/lib/voice/history': {},
  })('src/app/api/voice/calls/route.ts')
  const response = await route.POST(new Request('https://crm.test/api/voice/calls', { method: 'POST', body: '{}' }))
  assert.equal(response.status, 403); assert.equal(touched, false)
})
test('gateway rejects unauthenticated callbacks before provider requests', async () => {
  let touched = false
  const route = loader({
    '@/lib/voice/config': { authorizeBridge: async () => null, effectiveVoiceConfig: async () => { touched = true } },
    '@/lib/ai/agent-resolver': {},
  })('src/app/api/voice/[businessId]/chat/completions/route.ts')
  const response = await route.POST(new Request('https://crm.test', { method: 'POST', body: '{}' }), { params: Promise.resolve({ businessId: crypto.randomUUID() }) })
  assert.equal(response.status, 401); assert.equal(touched, false)
})

test('repeating an outbound request dials only once, including after a provider timeout', async () => {
  let record = null, dialCount = 0
  const db = { from() {
    let operation = 'select', values
    const query = {
      insert(v) { operation = 'insert'; values = v; return query },
      update(v) { operation = 'update'; values = v; return query },
      select() { return query }, eq() { return query },
      async single() {
        if (operation === 'insert') {
          if (record) return { error: { code: '23505' } }
          record = { ...values, id: crypto.randomUUID(), status: 'initiating', lead_id: null }
        }
        return { data: { ...record } }
      },
      async maybeSingle() { Object.assign(record, values); return { data: { ...record } } },
    }; return query
  } }
  const route = loader({
    '@/lib/business/require-role': { requirePermission: async () => ({ businessId: 'b' }), isDenied: () => false },
    '@/lib/voice/config': { loadVoiceConfig: async () => ({ enabled: true, api_key: 'secret', trigger_id: crypto.randomUUID(), dograh_origin: 'https://api.dograh.com' }), effectiveVoiceConfig: async () => base, voiceDb: () => db },
    '@/lib/voice/history': { customerContext: async () => '' },
  }, { fetch: async () => { dialCount++; throw new Error('timeout') } })('src/app/api/voice/calls/route.ts')
  const body = { request_id: crypto.randomUUID(), phone_number: '+14155550100' }
  const request = () => new Request('https://crm.test/api/voice/calls', { method: 'POST', body: JSON.stringify(body) })
  const first = await (await route.POST(request())).json()
  const second = await (await route.POST(request())).json()
  assert.equal(first.call.status, 'unknown'); assert.equal(second.duplicate, true)
  assert.equal(dialCount, 1)
})
test('webhook uses trusted run metadata, not forged browser phone/direction fields', async () => {
  let saved
  const db = { from() { return { async upsert(values) { saved = values; return {} } } } }
  const run = { id: 1, workflow_id: 2, is_completed: true, mode: 'smallwebrtc', call_type: 'inbound', initial_context: { customer_phone: '+14155550100', caller_number: '+14155550100', estatecall_call_id: crypto.randomUUID(), estatecall_session_token: crypto.randomUUID() }, gathered_context: { summary: 'Requested a viewing.' } }
  const route = loader({ '@/lib/voice/config': { authorizeBridge: async () => ({ api_key: 'private', dograh_origin: 'https://api.dograh.com' }), voiceDb: () => db } }, { fetch: async () => Response.json(run) })('src/app/api/voice/[businessId]/webhook/route.ts')
  const response = await route.POST(new Request('https://crm.test', { method: 'POST', body: JSON.stringify({ run_id: '1', workflow_id: '2', direction: 'outbound', phone_number: '+14155550100' }) }), { params: Promise.resolve({ businessId: 'our-business' }) })
  assert.equal(response.status, 200)
  assert.equal(saved.business_id, 'our-business'); assert.equal(saved.direction, 'web'); assert.equal(saved.phone_number, null)
  assert.equal(saved.summary, 'Requested a viewing.'); assert.equal(saved.session_token_hash.length, 64)
})

test('browser voice cannot be enabled without the Dograh key needed for verified summaries', async () => {
  let written = false
  const route = loader({
    '@/lib/business/require-role': { requirePermission: async () => ({ businessId: 'b' }), isDenied: () => false },
    '@/lib/ai/config': { loadAiConfig: async () => base },
    '@/lib/voice/config': {
      loadVoiceConfig: async () => ({ business_id: 'b', enabled: false, widget_enabled: false, api_key: null, bridge_key: 'existing', overrides: {}, widget_script_url: 'https://app.dograh.com/dograh-widget.js?token=test' }),
      voiceDb: () => { written = true; throw new Error('Should not write invalid configuration') },
    },
  })('src/app/api/voice/config/route.ts')
  const response = await route.PATCH(new Request('https://crm.test/api/voice/config', { method: 'PATCH', body: JSON.stringify({ widget_enabled: true }) }))
  assert.equal(response.status, 400)
  assert.match((await response.json()).error, /Dograh API key/)
  assert.equal(written, false)
})
