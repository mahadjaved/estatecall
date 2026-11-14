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
