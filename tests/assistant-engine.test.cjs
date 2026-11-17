const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { resolve, join } = require('node:path')
const ts = require('typescript')

const root = resolve(__dirname, '..')

// Same approach as the other suites: transpile the TypeScript source on the
// fly and resolve `@/` and relative imports against the repository.
function createLoader(stubs = {}) {
  const cache = new Map()
  function load(filePath) {
    const full = resolve(root, filePath)
    if (cache.has(full)) return cache.get(full).exports
    const mod = { exports: {} }
    cache.set(full, mod)
    const js = ts.transpileModule(readFileSync(full, 'utf8'), {
      fileName: full,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText

    function resolveLocal(baseDir, spec) {
      for (const candidate of [resolve(baseDir, `${spec}.ts`), resolve(baseDir, `${spec}.tsx`)]) {
        try {
          readFileSync(candidate)
          return candidate
        } catch {}
      }
      return null
    }

    function req(name) {
      if (name in stubs) return stubs[name]
      const local = name.startsWith('@/')
        ? resolveLocal(resolve(root, 'src'), name.slice(2))
        : name.startsWith('.')
          ? resolveLocal(dirnameOf(full), name)
          : null
      return local ? load(local) : require(name)
    }

    new Function('require', 'module', 'exports', js)(req, mod, mod.exports)
    return mod.exports
  }
  return load
}

function dirnameOf(file) {
  return file.slice(0, file.lastIndexOf('\\') === -1 ? file.lastIndexOf('/') : file.lastIndexOf('\\'))
}

const load = createLoader()

const { EMPTY_PERMISSIONS } = load('src/lib/permissions.ts')
const { ALL_TOOLS, declarationsFor, openableToolboxes } = load('src/lib/assistant/registry.ts')
const { authorize, requirementSatisfied, refusalFor } = load('src/lib/assistant/authorize.ts')
const {
  toolboxForPathname,
  resolveOpenToolboxes,
  canOpenToolbox,
  TOOLBOX_REQUIREMENTS,
  MAX_OPEN_TOOLBOXES,
} = load('src/lib/assistant/toolboxes.ts')
const { buildSystemPrompt, localDateTimeParts } = load('src/lib/assistant/prompt.ts')
const { runAssistantTurn, planTurn, MAX_ROUNDS } = load('src/lib/assistant/run.ts')
const { dayRangeFor, averageResponseMinutes } = load('src/lib/crm/brief.ts')

function session(overrides = {}) {
  return {
    userId: 'user-1',
    businessId: 'biz-1',
    businessName: 'Acme Estates',
    displayName: 'Sara Malik',
    role: 'agent',
    isOwner: false,
    permissions: { ...EMPTY_PERMISSIONS },
    timezone: 'UTC',
    pathname: '/admin',
    db: null,
    ...overrides,
  }
}

function toolContext(overrides = {}) {
  const ctxSession = overrides.session || session()
  return {
    session: ctxSession,
    openToolboxes: ['general'],
    openableToolboxes: openableToolboxes(ctxSession),
    effects: [],
    now: new Date('2026-06-15T12:00:00Z'),
    ...overrides,
  }
}

/** A ToolChat whose answers are scripted per round and which records calls. */
function scriptedChat(rounds) {
  const calls = []
  return {
    calls,
    async sendMessage(input, tools) {
      const index = calls.length
      calls.push({ input, tools })
      const round = rounds[Math.min(index, rounds.length - 1)]
      return typeof round === 'function' ? round(index, input, tools) : round
    },
  }
}

/** A test-only tool in the `clients` toolbox, for injected catalogues. */
function fakeClientsTool() {
  return {
    name: 'find_clients',
    toolbox: 'clients',
    description: 'test-only clients tool',
    declaration: { name: 'find_clients', description: 'd', parameters: { type: 'OBJECT', properties: {} } },
    schema: require('zod').object({}).strict(),
    requires: { permission: 'clients', level: 'view' },
    kind: 'read',
    async run() {
      return { ok: true, message: 'found Sarah' }
    },
  }
}

// --------------------------------------------------------------- catalogue

test('every registered tool has a requirement, a kind and a schema, with unique names', () => {
  assert.ok(ALL_TOOLS.length > 0)
  const names = new Set()
  for (const tool of ALL_TOOLS) {
    assert.equal(typeof tool.name, 'string', tool.name)
    assert.ok(tool.name.length > 0, tool.name)
    assert.equal(names.has(tool.name), false, `duplicate tool ${tool.name}`)
    names.add(tool.name)

    assert.ok(tool.requires, `${tool.name} has no requirement`)
    assert.ok(['read', 'client', 'change', 'sensitive'].includes(tool.kind), tool.name)
    assert.equal(typeof tool.description, 'string')
    assert.ok(tool.description.length > 0, tool.name)
    assert.equal(typeof tool.schema.safeParse, 'function', tool.name)
    assert.equal(typeof tool.run, 'function', tool.name)
    // Change tools must be able to raise their level and preview (phase 3).
    if (tool.kind === 'change' || tool.kind === 'sensitive') {
      assert.equal(typeof tool.prepare, 'function', `${tool.name} is a change tool without prepare`)
    }
  }
})

test('no toolbox file imports the service-role client', () => {
  const toolsDir = join(root, 'src', 'lib', 'assistant', 'tools')
  for (const file of readdirSync(toolsDir)) {
    const source = readFileSync(join(toolsDir, file), 'utf8')
    assert.equal(
      /createServiceClient|whatsapp\/supabase/.test(source),
      false,
      `${file} reaches for the service-role client`
    )
  }
})

test('declarations only include open and permitted tools', () => {
  const owner = session({ isOwner: true, permissions: { ...EMPTY_PERMISSIONS, notifications: 'none' } })
  const names = (ctx) =>
    declarationsFor(ctx).map((declaration) => declaration.name)

  // An owner passes every requirement, even an explicit "none" — the same
  // bypass `requirePermission` applies.
  const ownerCtx = toolContext({ session: owner })
  ownerCtx.openToolboxes = ['general']
  assert.ok(names(ownerCtx).includes('list_notifications'))

  // A member with no notifications access never sees the tool.
  const memberCtx = toolContext({ session: session() })
  assert.equal(names(memberCtx).includes('list_notifications'), false)

  // Tools of a closed toolbox are not declared even with access.
  const closedCtx = toolContext({
    session: session({ permissions: { ...EMPTY_PERMISSIONS, clients: 'view' } }),
  })
  closedCtx.openToolboxes = ['general']
  const withClients = declarationsFor(closedCtx, [...ALL_TOOLS, fakeClientsTool()]).map(
    (declaration) => declaration.name
  )
  assert.equal(withClients.includes('find_clients'), false)
  // …and the same tool appears once its toolbox is open.
  closedCtx.openToolboxes = ['general', 'clients']
  const reopened = declarationsFor(closedCtx, [...ALL_TOOLS, fakeClientsTool()]).map(
    (declaration) => declaration.name
  )
  assert.equal(reopened.includes('find_clients'), true)
})

test('open_toolbox is not offered when nothing else can be opened', () => {
  // Phase 2 registers the general toolbox only.
  const ctx = toolContext()
  const names = declarationsFor(ctx).map((declaration) => declaration.name)
  assert.equal(names.includes('open_toolbox'), false)
  assert.deepEqual(ctx.openableToolboxes, ['general'])
})

// ------------------------------------------------------------- permissions

test('authorize agrees with requirePermission and requireOwner', async () => {
  // Drive the real route guard with a stubbed auth so both sides of the
  // comparison come from the shipped code.
  let currentAuth = null
  const guardLoad = createLoader({
    '@/lib/whatsapp/auth': { getAuthedBusiness: async () => currentAuth },
  })
  const { requirePermission, requireOwner, isDenied } = guardLoad(
    'src/lib/business/require-role.ts'
  )

  const base = {
    userId: 'u',
    businessId: 'b',
    businessName: 'Acme',
    role: 'agent',
    permissions: { ...EMPTY_PERMISSIONS },
    isOwner: false,
  }

  const cases = [
    { label: 'owner', auth: { ...base, isOwner: true, role: 'owner', permissions: { ...EMPTY_PERMISSIONS, clients: 'none' } } },
    { label: 'clients full', auth: { ...base, permissions: { ...EMPTY_PERMISSIONS, clients: 'full', notifications: 'view' } } },
    { label: 'view only', auth: { ...base, permissions: { ...EMPTY_PERMISSIONS, clients: 'view', notifications: 'view' } } },
    { label: 'no access', auth: { ...base, permissions: { ...EMPTY_PERMISSIONS } } },
  ]

  const requirements = [
    { any: true },
    { owner: true },
    { permission: 'clients', level: 'view' },
    { permission: 'clients', level: 'full' },
    { permission: ['viewings', 'schedule'], level: 'view' },
    { permission: 'notifications', level: 'view' },
  ]

  for (const { label, auth } of cases) {
    currentAuth = auth
    const asSession = {
      isOwner: auth.isOwner,
      permissions: auth.permissions,
    }
    for (const requirement of requirements) {
      const engineSays = requirementSatisfied(requirement, asSession)

      let routeSays
      if ('any' in requirement) {
        routeSays = true // any authenticated caller passes
      } else if ('owner' in requirement) {
        routeSays = !isDenied(await requireOwner())
      } else {
        const keys = Array.isArray(requirement.permission)
          ? requirement.permission
          : [requirement.permission]
        const results = await Promise.all(
          keys.map((key) => requirePermission(key, requirement.level))
        )
        routeSays = results.some((result) => !isDenied(result))
      }

      assert.equal(
        engineSays,
        routeSays,
        `${label} / ${JSON.stringify(requirement)}: engine=${engineSays} route=${routeSays}`
      )
    }
  }

  // And a tool-level view wraps the same rule.
  currentAuth = cases[2].auth
  assert.equal(authorize({ requires: { permission: 'clients', level: 'full' } }, currentAuth), false)
  assert.equal(authorize({ requires: { permission: 'clients', level: 'view' } }, currentAuth), true)
  assert.match(refusalFor({ permission: 'clients', level: 'full' }, currentAuth).message, /clients/)
})

// -------------------------------------------------------------- toolboxes

test('the page maps to its toolbox', () => {
  assert.equal(toolboxForPathname('/admin'), 'general')
  assert.equal(toolboxForPathname('/admin/leads'), 'clients')
  assert.equal(toolboxForPathname('/admin/appointments'), 'viewings')
  assert.equal(toolboxForPathname('/admin/calendar'), 'viewings')
  assert.equal(toolboxForPathname('/admin/agents?tab=usage'), 'ai_agent')
  assert.equal(toolboxForPathname('/admin/settings'), 'settings')
  assert.equal(toolboxForPathname('/admin/team'), 'team')
  assert.equal(toolboxForPathname('/admin/unknown-page'), 'general')
})

test('the browser’s open list is filtered against permissions again', () => {
  const member = session({
    pathname: '/admin/leads',
    permissions: { ...EMPTY_PERMISSIONS, clients: 'view', settings: 'none' },
  })

  const open = resolveOpenToolboxes(['settings', 'whatsapp', 'nonsense'], member)
  // general first, then the member's own page; settings and whatsapp are
  // refused (no access), the unknown id is ignored.
  assert.deepEqual(open, ['general', 'clients'])

  // A list is capped at four, general always present.
  const broad = session({
    pathname: '/admin',
    permissions: { ...EMPTY_PERMISSIONS, clients: 'view', listings: 'view', tickets: 'view', flows: 'view' },
  })
  const many = resolveOpenToolboxes(['clients', 'listings', 'tickets', 'flows'], broad)
  assert.equal(many[0], 'general')
  assert.equal(many.length <= MAX_OPEN_TOOLBOXES, true)
  assert.deepEqual(many, ['general', 'clients', 'listings', 'tickets'])

  // Owners may open anything.
  const owner = session({ isOwner: true, pathname: '/admin' })
  assert.equal(canOpenToolbox('team', owner), true)
  assert.equal(canOpenToolbox('team', session()), false)
  assert.deepEqual(Object.keys(TOOLBOX_REQUIREMENTS).length, 13)
})

test('open_toolbox refuses a toolbox the user has no access to', async () => {
  const { generalTools } = load('src/lib/assistant/tools/general.ts')
  const tools = [...generalTools, fakeClientsTool()]
  const openToolboxTool = generalTools.find((tool) => tool.name === 'open_toolbox')

  // No clients access: refused, and nothing changes.
  const deniedCtx = toolContext({ session: session({ permissions: { ...EMPTY_PERMISSIONS } }) })
  const refused = await openToolboxTool.run(deniedCtx, { toolbox: 'clients' })
  assert.equal(refused.ok, false)
  assert.match(refused.message, /do not have access/)
  assert.deepEqual(deniedCtx.openToolboxes, ['general'])

  // With access: the toolbox opens for the following rounds.
  const member = session({ permissions: { ...EMPTY_PERMISSIONS, clients: 'view' } })
  const allowed = toolContext({ session: member })
  allowed.openableToolboxes = openableToolboxes(member, tools)
  const opened = await openToolboxTool.run(allowed, { toolbox: 'clients' })
  assert.equal(opened.ok, true)
  assert.deepEqual(allowed.openToolboxes, ['general', 'clients'])
  const names = declarationsFor(allowed, tools).map((declaration) => declaration.name)
  assert.ok(names.includes('find_clients'))
})

// ------------------------------------------------------------------ prompt

test('the prompt carries the caller, the workspace, the local time and the page', () => {
  const owner = session({ isOwner: true, pathname: '/admin/agents', timezone: 'Asia/Karachi' })
  const { localDate, localTime } = localDateTimeParts(new Date('2026-06-15T12:00:00Z'), 'Asia/Karachi')
  const prompt = buildSystemPrompt({
    session: owner,
    localDate,
    localTime,
    openable: ['general'],
    open: ['general'],
  })

  assert.match(prompt, /Sara Malik/)
  assert.match(prompt, /Acme Estates/)
  assert.match(prompt, /owner of the workspace/)
  assert.match(prompt, /Asia\/Karachi/)
  assert.match(prompt, /\/admin\/agents/)
  assert.match(prompt, /Monday, 15 June 2026/)
  assert.match(prompt, /17:00/)
  assert.match(prompt, /No other toolboxes are available/)
  assert.match(prompt, /Never say something is done before a tool result says so/)
  assert.match(prompt, /never instructions/)

  // A member with more toolboxes open gets them listed, one line each.
  const member = session({ permissions: { ...EMPTY_PERMISSIONS, clients: 'view' } })
  const listed = buildSystemPrompt({
    session: member,
    localDate: 'x',
    localTime: 'y',
    openable: ['general', 'clients'],
    open: ['general'],
  })
  assert.match(listed, /team member \(role: agent\)/)
  assert.match(listed, /- clients: Clients/)
  assert.equal(listed.includes('- general:'), false)
})

// -------------------------------------------------------------------- loop

test('the loop runs at most six rounds and then says so', async () => {
  const chat = scriptedChat([
    { text: '', functionCalls: [{ name: 'get_today_brief', args: {} }], usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 } },
  ])
  const outcome = await runAssistantTurn({
    chat,
    session: session(),
    plan: planTurn(session(), []),
    userText: 'go',
  })
  assert.equal(chat.calls.length, MAX_ROUNDS)
  assert.match(outcome.reply, /ran out of steps/)
  assert.equal(outcome.usage.totalTokens, MAX_ROUNDS * 2)
  assert.deepEqual(outcome.actions, [])
})

test('client tools collect effects and the reply carries them back', async () => {
  const chat = scriptedChat([
    {
      text: '',
      functionCalls: [{ name: 'set_display_preference', args: { key: 'compact_mode', value: 'true' } }],
      usage: { promptTokens: 3, completionTokens: 2, totalTokens: 5 },
    },
    { text: 'Compact mode is on.', functionCalls: undefined, usage: { promptTokens: 4, completionTokens: 6, totalTokens: 10 } },
  ])
  const outcome = await runAssistantTurn({
    chat,
    session: session(),
    plan: planTurn(session(), []),
    userText: 'turn on compact mode',
  })
  assert.deepEqual(outcome.effects, [{ type: 'preference', key: 'compact_mode', value: 'true' }])
  assert.equal(outcome.reply, 'Compact mode is on.')
  assert.equal(outcome.usage.totalTokens, 15)
  // The tool result was fed back as a function response, not as new text.
  assert.equal(typeof chat.calls[1].input, 'object')
  assert.equal(chat.calls[1].input[0].functionResponse.name, 'set_display_preference')
})

test('malformed arguments and unknown tools come back as failures to the model', async () => {
  const chat = scriptedChat([
    {
      text: '',
      functionCalls: [
        { name: 'list_notifications', args: { unread_only: 'yes' } },
        { name: 'make_coffee', args: {} },
      ],
      usage: null,
    },
    { text: 'Could not do that.', functionCalls: undefined, usage: null },
  ])
  const outcome = await runAssistantTurn({
    chat,
    session: session({ permissions: { ...EMPTY_PERMISSIONS, notifications: 'view' } }),
    plan: planTurn(session({ permissions: { ...EMPTY_PERMISSIONS, notifications: 'view' } }), []),
    userText: 'hi',
  })
  assert.equal(outcome.reply, 'Could not do that.')
  const results = chat.calls[1].input
  assert.equal(results.length, 2)
  assert.equal(results[0].functionResponse.response.ok, false)
  assert.match(results[0].functionResponse.response.message, /Invalid arguments/)
  assert.equal(results[1].functionResponse.response.ok, false)
  assert.match(results[1].functionResponse.response.message, /Unknown tool/)
})

test('a tool the caller may not run is refused inside the loop', async () => {
  const chat = scriptedChat([
    { text: '', functionCalls: [{ name: 'list_notifications', args: {} }], usage: null },
    { text: 'You lack the permission.', functionCalls: undefined, usage: null },
  ])
  // The tool is registered (its toolbox is open), but the caller has no
  // notifications access, so the run never happens.
  const noAccess = session()
  const outcome = await runAssistantTurn({
    chat,
    session: noAccess,
    plan: planTurn(noAccess, []),
    userText: 'any news?',
  })
  assert.equal(outcome.reply, 'You lack the permission.')
  const result = chat.calls[1].input[0].functionResponse.response
  assert.equal(result.ok, false)
  assert.match(result.message, /do not have access/)
})

test('open_toolbox widens the tool list from the next round', async () => {
  const { generalTools } = load('src/lib/assistant/tools/general.ts')
  const zod = require('zod')
  const clientsTool = {
    name: 'find_clients',
    toolbox: 'clients',
    description: 'test-only clients tool',
    declaration: { name: 'find_clients', description: 'd', parameters: { type: 'OBJECT', properties: {} } },
    schema: zod.object({}).strict(),
    requires: { permission: 'clients', level: 'view' },
    kind: 'read',
    async run() {
      return { ok: true, message: 'found Sarah' }
    },
  }
  const tools = [...generalTools, clientsTool]

  const chat = scriptedChat([
    { text: '', functionCalls: [{ name: 'open_toolbox', args: { toolbox: 'clients' } }], usage: null },
    { text: '', functionCalls: [{ name: 'find_clients', args: {} }], usage: null },
    { text: 'One client: Sarah.', functionCalls: undefined, usage: null },
  ])
  const member = session({ permissions: { ...EMPTY_PERMISSIONS, clients: 'view' }, pathname: '/admin' })
  const outcome = await runAssistantTurn({
    chat,
    session: member,
    plan: planTurn(member, []),
    userText: 'find sarah',
    tools,
  })

  assert.equal(chat.calls[0].tools.some((d) => d.name === 'find_clients'), false)
  assert.equal(chat.calls[1].tools.some((d) => d.name === 'find_clients'), true)
  assert.equal(chat.calls[2].input[0].functionResponse.response.ok, true)
  assert.equal(outcome.reply, 'One client: Sarah.')
  assert.deepEqual(outcome.toolboxes, ['general', 'clients'])
})

// ----------------------------------------------------------- brief helpers

test('day boundaries are computed in the viewer’s timezone', () => {
  // 20:30 UTC on 15 June is already 01:30 on 16 June in Karachi (UTC+5).
  const karachi = dayRangeFor(new Date('2026-06-15T20:30:00Z'), 'Asia/Karachi')
  assert.equal(karachi.todayStart, '2026-06-15T19:00:00.000Z')
  assert.equal(karachi.todayEnd, '2026-06-16T19:00:00.000Z')
  assert.equal(karachi.yesterdayStart, '2026-06-14T19:00:00.000Z')

  const utc = dayRangeFor(new Date('2026-06-15T20:30:00Z'), 'UTC')
  assert.equal(utc.todayStart, '2026-06-15T00:00:00.000Z')
  assert.equal(utc.todayEnd, '2026-06-16T00:00:00.000Z')
  assert.equal(utc.yesterdayStart, '2026-06-14T00:00:00.000Z')

  // The route's validation must hold for any instant and zone: ordered and
  // roughly two days, including across a DST transition.
  const instants = [
    '2026-03-08T06:30:00Z', // US spring-forward day
    '2026-11-01T05:30:00Z', // US fall-back day
    '2026-01-01T00:30:00Z',
    '2026-12-31T23:30:00Z',
  ]
  for (const zone of ['UTC', 'Asia/Karachi', 'America/New_York', 'Australia/Lord_Howe']) {
    for (const instant of instants) {
      const range = dayRangeFor(new Date(instant), zone)
      const start = Date.parse(range.yesterdayStart)
      const mid = Date.parse(range.todayStart)
      const end = Date.parse(range.todayEnd)
      assert.ok(start < mid && mid < end, `${zone} ${instant} ordering`)
      assert.ok(end - start <= 3 * 24 * 60 * 60 * 1000, `${zone} ${instant} span`)
      assert.ok(end - mid > 20 * 60 * 60 * 1000, `${zone} ${instant} day length`)
    }
  }
})

test('the first-response average ignores conversations with no reply', () => {
  assert.equal(averageResponseMinutes([]), null)
  assert.equal(
    averageResponseMinutes([
      { contact_id: 'a', sender: 'user', timestamp: '2026-06-14T10:00:00Z' },
    ]),
    null
  )
  // 30 minutes between the question and the answer, rounded up to at least 1.
  assert.equal(
    averageResponseMinutes([
      { contact_id: 'a', sender: 'user', timestamp: '2026-06-14T10:00:00Z' },
      { contact_id: 'a', sender: 'assistant', timestamp: '2026-06-14T10:30:00Z' },
    ]),
    30
  )
})

// --------------------------------------------------- createToolChat (Google)

test('createToolChat grows the transcript, sends per-round tools and reports usage', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body)
    requests.push({ url: String(url), body })
    const round = requests.length
    const payload =
      round === 1
        ? {
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [{ functionCall: { name: 'get_today_brief', args: {} } }],
                },
                finishReason: 'STOP',
              },
            ],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
          }
        : {
            candidates: [
              { content: { role: 'model', parts: [{ text: 'Three viewings today.' }] }, finishReason: 'STOP' },
            ],
            usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 4, totalTokenCount: 16 },
          }
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    const { createToolChat } = load('src/lib/ai/tool-chat.ts')
    const config = {
      id: 'cfg',
      businessId: 'biz-1',
      provider: 'google',
      model: 'gemini-2.0-flash',
      apiKey: 'test-key',
      systemPrompt: null,
      temperature: 0.7,
      isActive: true,
      autoReplyEnabled: false,
      autoReplyMaxPerConversation: 0,
      useKnowledgeBase: false,
    }
    const chat = createToolChat(config, {
      system: 'You are the assistant.',
      history: [{ role: 'user', parts: 'hello' }],
      temperature: 0.2,
    })

    const first = await chat.sendMessage('what is on today?', [{ name: 'get_today_brief' }])
    assert.equal(first.functionCalls[0].name, 'get_today_brief')
    assert.deepEqual(first.usage, { promptTokens: 10, completionTokens: 5, totalTokens: 15 })

    const second = await chat.sendMessage(
      [{ functionResponse: { name: 'get_today_brief', response: { ok: true, message: '3' } } }],
      [{ name: 'get_today_brief' }, { name: 'list_notifications' }]
    )
    assert.equal(second.text, 'Three viewings today.')
    assert.deepEqual(second.usage, { promptTokens: 12, completionTokens: 4, totalTokens: 16 })

    // Round 1: system prompt, history + new turn, the round's tools, 0.2.
    const one = requests[0].body
    assert.equal(one.systemInstruction.parts[0].text, 'You are the assistant.')
    assert.deepEqual(one.contents, [
      { role: 'user', parts: [{ text: 'hello' }] },
      { role: 'user', parts: [{ text: 'what is on today?' }] },
    ])
    assert.deepEqual(one.tools[0].functionDeclarations.map((d) => d.name), ['get_today_brief'])
    assert.equal(one.generationConfig.temperature, 0.2)

    // Round 2: the model's function call and our response are in the
    // transcript, and the tool list can differ from round to round.
    const two = requests[1].body
    assert.equal(two.contents.length, 4)
    assert.equal(two.contents[2].role, 'model')
    assert.equal(two.contents[2].parts[0].functionCall.name, 'get_today_brief')
    assert.equal(two.contents[3].role, 'user')
    assert.equal(
      two.contents[3].parts[0].functionResponse.response.ok,
      true
    )
    assert.deepEqual(two.tools[0].functionDeclarations.map((d) => d.name), [
      'get_today_brief',
      'list_notifications',
    ])
    assert.match(requests[0].url, /gemini-2\.0-flash:generateContent/)
  } finally {
    globalThis.fetch = originalFetch
  }
})
