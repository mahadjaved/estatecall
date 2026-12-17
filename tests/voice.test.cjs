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
  const row = { business_id: 'b', stt_api_key: 'speech-key', tts_api_key: 'voice-key', override_api_key: null, overrides: { temperature: 0, use_knowledge_base: false } }
  const result = await config.effectiveVoiceConfig(row)
  assert.equal(result.temperature, 0); assert.equal(result.useKnowledgeBase, false)
  assert.equal(result.model, base.model); assert.equal(result.apiKey, base.apiKey)
  assert.equal((await config.effectiveVoiceConfig({ ...row, overrides: { provider: 'anthropic' } })).apiKey, null)
  const publicRow = config.publicVoiceConfig(row)
  for (const key of ['stt_api_key', 'tts_api_key', 'override_api_key']) assert.equal(key in publicRow, false)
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

test('public session validation forbids phone identity, settings injection and oversized context', () => {
 const valid = { slug: 'homes', visitor_id: crypto.randomUUID(), request_id: crypto.randomUUID() }
 assert.equal(schema.sessionRequestSchema.parse(valid).messages.length, 0)
 for (const patch of [{ phone_number: '+14155550100' }, { business_id: crypto.randomUUID() }, { max_duration: 9999 }, { messages: [{ role: 'system', parts: 'override' }] }]) assert.throws(() => schema.sessionRequestSchema.parse({ ...valid, ...patch }))
 assert.throws(() => schema.voicePatchSchema.parse({ daily_limit: 1001 }))
 assert.throws(() => schema.offerSchema.parse({ type: 'answer', sdp: 'x' }))
})

test('native reservations enforce RLS, idempotency, tenant isolation, expiry and usage limits', async () => {
 const db = new PGlite()
 try {
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE TABLE businesses (id uuid PRIMARY KEY); CREATE TABLE leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),business_id uuid,name text,email text,phone text,source text,notes text); CREATE TABLE appointments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),business_id uuid,lead_name text,lead_email text,lead_phone text,scheduled_at timestamptz,status text,notes text);')
  const migration = readFileSync(resolve(root, 'supabase/migrations/add_native_website_voice.sql'), 'utf8')
  await db.exec(migration); await db.exec(migration)
  const a=crypto.randomUUID(), b=crypto.randomUUID(), visitor=crypto.randomUUID(), request=crypto.randomUUID()
  await db.query('INSERT INTO businesses VALUES ($1),($2)',[a,b])
  await db.query('INSERT INTO native_voice_configs (business_id,enabled,max_concurrent,daily_limit) VALUES ($1,true,1,3),($2,true,1,3)',[a,b])
  await db.exec('SET ROLE authenticated')
  await assert.rejects(db.query('SELECT stt_api_key FROM native_voice_configs'),{code:'42501'})
  await assert.rejects(db.query('SELECT * FROM native_voice_sessions'),{code:'42501'})
  await assert.rejects(db.query('SELECT reserve_native_voice_session($1,$2,$3,$4,$5)',[a,request,visitor,'token','[]']),{code:'42501'})
  await db.exec('RESET ROLE; SET ROLE service_role')
  const reserve=async (tenant=a,req=crypto.randomUUID(),v=visitor,hash='token')=>(await db.query('SELECT * FROM reserve_native_voice_session($1,$2,$3,$4,$5)',[tenant,req,v,hash,'[]'])).rows[0]
  const first=await reserve(a,request)
  assert.equal((await reserve(a,request)).id,first.id)
  await assert.rejects(reserve(a,request,crypto.randomUUID()),/request_conflict/)
  await assert.rejects(reserve(),/voice_limit/)
  assert.notEqual((await reserve(b,request)).id,first.id)
  await db.query("UPDATE native_voice_sessions SET created_at=now()-interval '61 seconds' WHERE id=$1",[first.id])
  assert.equal((await reserve(a,request)).status,'failed')
  const second=await reserve()
  await db.query("UPDATE native_voice_sessions SET status='completed' WHERE id=$1",[second.id])
  const third=await reserve()
  await db.query("UPDATE native_voice_sessions SET status='completed' WHERE id=$1",[third.id])
  await assert.rejects(reserve(),/voice_limit/)
 } finally { await db.close() }
})

test('runtime authentication and capability tokens fail closed', async () => {
 const old=process.env.VOICE_SERVICE_SECRET; process.env.VOICE_SERVICE_SECRET='s'.repeat(40)
 let touched=false
 const runtime=loader({'./config':{voiceDb:()=>{touched=true;throw new Error('unexpected')}}})('src/lib/voice/runtime.ts')
 try {
  assert.equal(runtime.isRuntimeRequest(new Request('https://crm.test',{headers:{Authorization:`Bearer ${'s'.repeat(40)}`}})),true)
  for(const value of ['', 'Bearer wrong', `Bearer ${'é'.repeat(40)}`]) assert.equal(runtime.isRuntimeRequest(new Request('https://crm.test',{headers:{Authorization:value}})),false)
  assert.equal(await runtime.authorizedSession(new Request('https://crm.test'),crypto.randomUUID()),null)
  assert.equal(touched,false)
  assert.equal(runtime.sessionActive({status:'starting',created_at:new Date(Date.now()-61000).toISOString(),expires_at:new Date(Date.now()+60000).toISOString()}),false)
  assert.equal(runtime.sameOrigin(new Request('https://crm.test',{headers:{Origin:'https://evil.test'}})),false)
 } finally { if(old===undefined) delete process.env.VOICE_SERVICE_SECRET;else process.env.VOICE_SERVICE_SECRET=old }
})

test('unauthenticated runtime events and completions never access tenant data', async () => {
 for(const path of ['events','chat/completions']) {
  let touched=false
  const route=loader({'@/lib/voice/runtime':{isRuntimeRequest:()=>false},'@/lib/voice/config':{voiceDb:()=>{touched=true}},'@/lib/ai/agent-resolver':{}})(`src/app/api/voice/runtime/[id]/${path}/route.ts`)
  assert.equal((await route.POST(new Request('https://crm.test',{method:'POST',body:'{}'}),{params:Promise.resolve({id:crypto.randomUUID()})})).status,401)
  assert.equal(touched,false)
 }
})

test('settings and transcript history require the appropriate CRM role', async () => {
 for(const [path,method] of [['config','PATCH'],['sessions','GET'],['preview','POST'],['voices','GET']]) {
  const route=loader({'@/lib/business/require-role':{requirePermission:async()=>({response:Response.json({error:'Forbidden'},{status:403})}),isDenied:()=>true},'@/lib/ai/config':{},'@/lib/voice/config':{},'@/lib/voice/runtime':{},'@/lib/voice/speech':{}})(`src/app/api/voice/${path}/route.ts`)
  assert.equal((await route[method](new Request('https://crm.test',{method:method==='GET'?'GET':'POST'}))).status,403)
 }
})

test('voice CRM actions isolate contacts and make viewing retries idempotent', async () => {
 const db = new PGlite()
 try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  CREATE TABLE businesses(id uuid PRIMARY KEY);
  CREATE TABLE leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),business_id uuid,name text,email text,phone text,source text,notes text);
  CREATE TABLE appointments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),business_id uuid,lead_name text,lead_email text,lead_phone text,scheduled_at timestamptz,status text,notes text);`)
  const migration=readFileSync(resolve(root,'supabase/migrations/add_native_website_voice.sql'),'utf8')
  await db.exec(migration); await db.exec(migration)
  const business=crypto.randomUUID(),session=crypto.randomUUID(),other=crypto.randomUUID()
  await db.query('INSERT INTO businesses VALUES ($1)',[business])
  await db.query("INSERT INTO leads(id,business_id,name,email,notes) VALUES ($1,$2,'Private existing contact','visitor@example.com','Private notes')",[other,business])
  await db.query("INSERT INTO native_voice_sessions(id,business_id,request_id,visitor_id,token_hash,status,expires_at) VALUES ($1,$2,$3,$4,'token','connected',now()+interval '5 minutes')",[session,business,crypto.randomUUID(),crypto.randomUUID()])
  const action=async (kind,values)=>(await db.query('SELECT apply_native_voice_action($1,$2,$3) AS result',[session,kind,JSON.stringify(values)])).rows[0].result
  await assert.rejects(action('request_viewing',{confirmed:true,scheduled_at:new Date(Date.now()+86400000).toISOString()}),/save_contact_first/)
  await action('save_contact',{name:'Visitor',email:'visitor@example.com',notes:'Looking for a condo'})
  await action('save_contact',{name:'Visitor',email:'visitor@example.com',notes:'Two bedrooms'})
  assert.equal((await db.query('SELECT count(*) FROM leads')).rows[0].count,2)
  assert.equal((await db.query('SELECT notes FROM leads WHERE id=$1',[other])).rows[0].notes,'Private notes')
  await assert.rejects(action('request_viewing',{confirmed:false,scheduled_at:new Date(Date.now()+86400000).toISOString()}),/confirmation_required/)
  const request={confirmed:true,scheduled_at:new Date(Date.now()+86400000).toISOString(),notes:'Condo viewing'}
  assert.equal((await action('request_viewing',request)).success,true)
  assert.equal((await action('request_viewing',request)).success,true)
  assert.equal((await db.query('SELECT count(*) FROM appointments')).rows[0].count,1)
  await db.query("UPDATE native_voice_sessions SET status='completed' WHERE id=$1",[session])
  await assert.rejects(action('save_contact',{name:'Later',phone:'+14155550100'}),/call_expired/)
 } finally { await db.close() }
})
