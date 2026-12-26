const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { test } = require('node:test')
const ts = require('typescript')

const root = resolve(__dirname, '..')
const admin = 'src/app/(dashboard)/admin'

function readSource(path) {
  return readFileSync(resolve(root, path), 'utf8')
}

function toJavaScript(source) {
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
}

const writeResult = {}
new Function('exports', toJavaScript(readSource('src/lib/crm/write-result.ts')))(writeResult)

// Exercise the page handlers against a Supabase query stub without starting Next.
function handlers(path, component, names, bindings) {
  const file = ts.createSourceFile(path, readSource(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const declaration = file.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === component)
  const definitions = declaration.body.statements
    .flatMap((node) => ts.isVariableStatement(node) ? [...node.declarationList.declarations]
      : ts.isFunctionDeclaration(node) && node.name ? [node] : [])
    .filter((node) => names.includes(node.name.getText(file)))
    .map((node) => ts.isFunctionDeclaration(node) ? node.getText(file) : 'const ' + node.getText(file))
  assert.equal(definitions.length, names.length)
  const factory = new Function(...Object.keys(bindings), toJavaScript(
    definitions.join('\n') + '\nreturn { ' + names.join(', ') + ' }',
  ))
  return factory(...Object.values(bindings))
}

function fixture({ result = { data: { id: 'saved-id' }, error: null }, user = { id: 'agent' },
  business = { id: 'agency' }, notificationError = null, canEdit = true, refresh = true } = {}) {
  const events = []
  const filters = []
  const client = {
    auth: { getUser: async () => ({ data: { user } }) },
    from(table) {
      const query = {
        insert(payload) {
          events.push({ table, operation: 'insert', payload })
          return table === 'notifications' ? Promise.resolve({ error: notificationError }) : query
        },
        update(payload) { events.push({ table, operation: 'update', payload }); return query },
        delete() { events.push({ table, operation: 'delete' }); return query },
        eq(key, value) { filters.push([key, value]); return query },
        select() { return query },
        async maybeSingle() { return typeof result === 'function' ? result() : result },
      }
      return query
    },
  }
  return {
    events,
    filters,
    bindings: {
      ...writeResult, canEdit, businessId: business?.id, createClient: () => client,
      submitPending: { current: false }, mutationPending: { current: false },
      createAttempt: { current: null },
      fetch: async (path, request) => {
        assert.equal(path, '/api/crm/clients')
        if (!user || !business) return { ok: false, json: async () => ({ error: 'Agency access unavailable' }) }
        const payload = JSON.parse(request.body)
        assert.ok(payload.requestId)
        events.push({ table: 'leads', operation: 'insert', payload })
        const response = typeof result === 'function' ? result() : result
        return {
          ok: !response.error,
          json: async () => response.error ? { error: response.error.message } : response.data ?? {},
        }
      },
      getAccessibleBusiness: async () => business,
      setSubmitting: (value) => events.push({ submitting: value }),
      setDialogOpen: (value) => events.push({ open: value }),
      reset: () => events.push({ reset: true }),
      fetchLeads: async () => refresh,
      fetchData: async () => refresh,
      addToast: (toast) => events.push({ toast }),
    },
  }
}

const clientForm = { name: ' Sarah ', email: 'sarah@example.test' }
const clientSubmit = (f) => handlers(admin + '/leads/page.tsx', 'LeadsPage', ['onSubmit'], f.bindings).onSubmit
const hasSuccess = (f) => f.events.some((event) => event.toast?.type === 'success')

test('client creation guards simultaneous submissions and confirms the returned row', async () => {
  const f = fixture()
  const submit = clientSubmit(f)
  await Promise.all([submit(clientForm), submit(clientForm)])
  assert.equal(f.events.filter((event) => event.table === 'leads').length, 1)
  assert.equal(f.events.find((event) => event.table === 'leads').payload.name, 'Sarah')
  assert.ok(hasSuccess(f))
  assert.ok(f.events.some((event) => event.open === false))
  assert.deepEqual(f.events.at(-1), { submitting: false })
})

for (const [description, options] of [
  ['database rejection', { result: { data: null, error: { message: 'database rejection' } } }],
  ['network rejection', { result: () => { throw new Error('Network unavailable') } }],
  ['missing authentication', { user: null }],
  ['missing agency', { business: null }],
  ['zero affected rows', { result: { data: null, error: null } }],
]) {
  test(`client creation keeps inputs and releases the submit lock after ${description}`, async () => {
    const f = fixture(options)
    await clientSubmit(f)(clientForm)
    assert.ok(f.events.some((event) => event.toast?.type === 'error'))
    assert.equal(hasSuccess(f), false)
    assert.equal(f.events.some((event) => event.reset || event.open === false), false)
    assert.deepEqual(f.events.at(-1), { submitting: false })
    assert.equal(f.bindings.submitPending.current, false)
  })
}

test('a committed client save reports a failed refresh separately', async () => {
  const f = fixture({ refresh: false })
  await clientSubmit(f)(clientForm)
  assert.ok(hasSuccess(f))
  assert.ok(f.events.some((event) => event.toast?.type === 'info'))
})

function viewingFixture({ canEdit = true, when = '2027-03-01T15:00', saveError, confirmation } = {}) {
  const events = []
  const bindings = {
    canEdit, when, name: ' Sarah ', email: '', phone: '', notes: '', clientId: '', listingId: '', outcome: '',
    appointment: undefined, contact: undefined, origin: 'viewings', kind: 'showing', duration: 45,
    inFlight: { current: false }, requestKeys: { current: new Map() },
    format: require('date-fns').format,
    setSaving: (saving) => events.push({ saving }),
    setError: (error) => events.push({ error }),
    addToast: (toast) => events.push({ toast }),
    onSaved: (saved) => events.push({ saved }),
    bookingFeedback: (state) => state === 'failed' ? 'Confirmation could not be sent.' : '',
    saveViewing: async (_keys, payload, feedback) => {
      events.push({ payload })
      if (saveError) throw new Error(saveError)
      feedback(confirmation)
      return { id: 'saved-viewing' }
    },
  }
  const { submit } = handlers(admin + '/calendar/appointment-dialog.tsx', 'AppointmentDialog', ['submit'], bindings)
  return { events, submit: () => submit({ preventDefault() {} }) }
}

test('failed viewing creation keeps the form open and releases the pending guard', async () => {
  const f = viewingFixture({ saveError: 'Slot already taken' })
  await f.submit()
  assert.ok(f.events.some((event) => event.error === 'Slot already taken'))
  assert.equal(f.events.some((event) => event.saved || event.toast), false)
  assert.deepEqual(f.events.at(-1), { saving: false })
})

test('invalid viewing dates fail before any write', async () => {
  const f = viewingFixture({ when: 'invalid' })
  await f.submit()
  assert.equal(f.events.some((event) => event.payload), false)
  assert.ok(f.events.some((event) => event.error))
})

test('viewing notification failure keeps the saved viewing and reports delivery separately', async () => {
  const f = viewingFixture({ confirmation: 'failed' })
  await Promise.all([f.submit(), f.submit()])
  assert.equal(f.events.filter((event) => event.payload).length, 1)
  assert.equal(f.events.find((event) => event.saved).saved.id, 'saved-viewing')
  assert.ok(f.events.some((event) => event.toast?.type === 'success'))
  assert.ok(f.events.some((event) => event.toast?.type === 'info'))
})

const runListingAction = (_id, _action, work) => work()

function listingDetail(f) {
  return handlers(admin + '/listings/[id]/page.tsx', 'ListingDetailPage',
    ['mutateListing', 'toggleVisibleToAI', 'deleteListing'], {
      ...f.bindings, listing: { id: 'listing', is_visible_to_ai: false },
      setListing: (saved) => f.events.push({ saved }),
      confirm: async () => true,
      run: runListingAction,
      navigate: (path) => f.events.push({ path }),
    })
}

test('failed listing mutations keep current state and navigation', async () => {
  const f = fixture({ result: { data: null, error: null } })
  const detail = listingDetail(f)
  await detail.toggleVisibleToAI()
  await detail.deleteListing()
  assert.equal(f.events.some((event) => event.saved || event.path), false)
  assert.equal(f.events.filter((event) => event.toast?.type === 'error').length, 2)
  assert.equal(hasSuccess(f), false)
})

test('the AI visibility toast reflects the returned listing row', async () => {
  for (const [value, title] of [[true, 'Visible to AI'], [false, 'Hidden from AI']]) {
    const saved = { id: 'listing', is_visible_to_ai: value }
    const f = fixture({ result: { data: saved, error: null } })
    await listingDetail(f).toggleVisibleToAI()
    assert.ok(f.events.some((event) => event.saved === saved))
    assert.ok(f.events.some((event) => event.toast?.title === title))
    assert.deepEqual(f.filters, [['id', 'listing'], ['business_id', 'agency']])
  }
})

test('listing deletion navigates only after a confirmed write', async () => {
  const f = fixture()
  await listingDetail(f).deleteListing()
  assert.ok(hasSuccess(f))
  assert.ok(f.events.some((event) => event.path === '/admin/listings'))
})

test('read-only permissions prevent writes', async () => {
  const f = fixture({ canEdit: false })
  const viewing = viewingFixture({ canEdit: false })
  await Promise.all([clientSubmit(f)(clientForm), viewing.submit(), listingDetail(f).deleteListing()])
  assert.deepEqual(f.events, [])
  assert.deepEqual(viewing.events, [])
})

test('clear filters resets listing search, status and type together', () => {
  const filters = { search: 'house', status: 'available', type: 'townhouse' }
  const { clearFilters } = handlers(admin + '/listings/page.tsx', 'ListingsPage', ['clearFilters'], {
    setSearchQuery: (value) => { filters.search = value },
    setStatusFilter: (value) => { filters.status = value },
    setTypeFilter: (value) => { filters.type = value },
  })
  clearFilters()
  assert.deepEqual(filters, { search: '', status: 'all', type: 'all' })
})

test('listing list keeps the old rows after failed updates and deletes', async () => {
  const f = fixture({ result: { data: null, error: { message: 'denied' } } })
  const list = handlers(admin + '/listings/page.tsx', 'ListingsPage',
    ['mutateListing', 'toggleActive', 'deleteListing'], {
      ...f.bindings,
      confirm: async () => true,
      run: runListingAction,
      setListings: () => f.events.push({ listChanged: true }),
      refreshAfterSave: async () => f.events.push({ refreshed: true }),
    })
  await list.toggleActive({ id: 'listing', is_active: false })
  await list.deleteListing('listing')
  assert.equal(f.events.some((event) => event.listChanged || event.refreshed), false)
  assert.equal(f.events.filter((event) => event.toast?.type === 'error').length, 2)
  assert.equal(hasSuccess(f), false)
})

test('listing modal closes through its saved callback only when a row is returned', async () => {
  for (const data of [null, { id: 'saved-listing' }]) {
    const f = fixture({ result: { data, error: null } })
    const { onSubmit } = handlers(admin + '/listings/listing-form-modal.tsx', 'ListingFormModal',
      ['onSubmit'], {
        ...f.bindings, listing: { id: 'listing' }, selectedFeatures: [], photos: [],
        setError: (error) => f.events.push({ error }),
        onSaved: (saved) => f.events.push({ saved }),
      })
    await onSubmit({ title: 'Updated title' })
    assert.deepEqual(f.filters, [['id', 'listing'], ['business_id', 'agency']])
    assert.equal(f.events.some((event) => Boolean(event.saved)), Boolean(data))
    assert.equal(f.events.some((event) => Boolean(event.error)), !data)
    assert.deepEqual(f.events.at(-1), { submitting: false })
  }
})
