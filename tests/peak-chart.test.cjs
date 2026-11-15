const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

function load(path, stubs = {}) {
  const source = readFileSync(resolve(__dirname, '..', path), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', js)(name => stubs[name] || require(name), module, module.exports)
  return module.exports
}

const { PeakChart } = load('src/components/ui/peak-chart.tsx')
const { CrmPeakChart } = load('src/components/ui/crm-peak-chart.tsx', { './peak-chart': { PeakChart } })

test('CRM chart exposes the exact points in a labeled data table, including zeroes', () => {
  const html = renderToStaticMarkup(React.createElement(CrmPeakChart, {
    points: [{ label: 'Jan 1', value: 0 }, { label: 'Jan 2', value: 42 }],
    title: 'Appointments', caption: 'Scheduled per day', updatedText: 'Live', value: 42, valueLabel: 'appointments',
  }))
  assert.match(html, /<summary[^>]*>View chart data<\/summary>/)
  assert.match(html, /<caption[^>]*>Appointments<\/caption>/)
  assert.match(html, /Jan 1<\/th><td[^>]*>0<\/td>/)
  assert.match(html, /Jan 2<\/th><td[^>]*>42<\/td>/)
})

test('CRM peak has inherited font, no demo menu or fabricated trend', () => {
  const html = renderToStaticMarkup(React.createElement(PeakChart, {
    width: 300, data: [0, 0], labels: ['A', 'B'], value: 0, valueSuffix: '',
    title: 'Listing status', caption: 'Recent listings', updatedText: 'Status comparison',
    trend: 'none', periods: [], font: 'inherit',
  }))
  assert.match(html, /font-family:inherit/)
  assert.match(html, /Listing status/)
  assert.doesNotMatch(html, /role="listbox"|aria-haspopup="listbox"|Conversion rate|Weekly/)
})

test('PeakChart supports independent wide and tall responsive dimensions and custom border radius', () => {
  const wideHtml = renderToStaticMarkup(React.createElement(PeakChart, {
    width: 780,
    height: 320,
    borderRadius: 20,
    halo: false,
    data: [10, 40, 25, 80, 60],
    labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    value: 215,
    valueSuffix: '',
    title: 'Appointments',
    caption: 'Scheduled this month',
    updatedText: 'Scheduled per day',
    trend: 'none',
    periods: [],
  }))
  assert.match(wideHtml, /width:780px;height:320px;border-radius:20\.00px/)
  assert.match(wideHtml, /overflow:hidden/)

  const tallHtml = renderToStaticMarkup(React.createElement(PeakChart, {
    width: 440,
    height: 460,
    borderRadius: 20,
    halo: false,
    data: [5, 15, 30],
    value: 50,
    valueSuffix: '',
    title: 'Leads',
    caption: 'Weekly',
    updatedText: 'Live',
    trend: 'none',
    periods: [],
  }))
  assert.match(tallHtml, /width:440px;height:460px;border-radius:20\.00px/)
})

test('CrmPeakChart removes the 360px clamp, supports fillHeight, and keeps sr-only table when collapsibleData is false', () => {
  const crmSource = readFileSync(resolve(__dirname, '..', 'src/components/ui/crm-peak-chart.tsx'), 'utf8')
  assert.doesNotMatch(crmSource, /Math\.min\(360/)

  const hiddenToggleHtml = renderToStaticMarkup(React.createElement(CrmPeakChart, {
    points: [{ label: 'AI Chat', value: 34 }, { label: 'WhatsApp', value: 3 }],
    title: 'Leads by source',
    caption: 'Top sources shown below',
    updatedText: 'Source comparison',
    value: 37,
    valueLabel: 'leads',
    height: 250,
    collapsibleData: false,
  }))
  assert.doesNotMatch(hiddenToggleHtml, /<details/)
  assert.match(hiddenToggleHtml, /class="sr-only"/)
  assert.match(hiddenToggleHtml, /AI Chat<\/th><td[^>]*>34<\/td>/)

  const stretchHtml = renderToStaticMarkup(React.createElement(CrmPeakChart, {
    points: [{ label: 'Nov 15', value: 2 }],
    title: 'Appointments',
    caption: 'Scheduled in the next 7 days',
    updatedText: 'Scheduled per day',
    value: 2,
    valueLabel: 'appointments',
    height: 370,
    fillHeight: true,
  }))
  assert.match(stretchHtml, /flex-1/)
  assert.match(stretchHtml, /min-height:370px/)
})

test('PeakChart handles empty, single-point, and all-zero datasets across wide and compact sizes', () => {
  for (const data of [[], [7], [0, 0, 0, 0]]) {
    const html = renderToStaticMarkup(React.createElement(PeakChart, {
      width: 640,
      height: 260,
      borderRadius: 20,
      halo: false,
      data,
      value: 0,
      valueSuffix: '',
      title: 'Empty check',
      caption: 'Zeroes',
      updatedText: 'Live',
      trend: 'none',
      periods: [],
    }))
    assert.match(html, /Empty check/)
  }
})

test('dashboard and AI usage graph widgets sit outside plain card containers while normal widgets stay in cards', () => {
  const adminPage = readFileSync(resolve(__dirname, '..', 'src/app/(dashboard)/admin/page.tsx'), 'utf8')
  const aiUsage = readFileSync(resolve(__dirname, '..', 'src/app/(dashboard)/admin/agents/ai-usage.tsx'), 'utf8')

  // Graph sections are frameless <section> blocks, not wrapped in <Card> or .card-surface
  assert.doesNotMatch(adminPage, /<Card className="lg:col-span-4/)
  assert.doesNotMatch(adminPage, /<Card className="lg:col-span-3/)
  assert.doesNotMatch(adminPage, /<Card className="lg:col-span-2">/)
  assert.match(adminPage, /<section className="lg:col-span-4/)
  assert.match(adminPage, /<section className="lg:col-span-3/)
  assert.match(adminPage, /<section className="lg:col-span-2/)
  // Normal widgets remain in <Card>
  assert.match(adminPage, /Recent Appointments/)
  assert.match(adminPage, /Chat Logs/)

  // AI usage graphs sit in frameless <section>, while Stat and Recent calls keep .card-surface
  assert.match(aiUsage, /<section className="flex flex-col gap-3 min-w-0">/)
  assert.match(aiUsage, /Recent calls/)
  assert.match(aiUsage, /card-surface/)
})
