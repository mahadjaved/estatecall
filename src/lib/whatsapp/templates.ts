import type { ApprovedTemplate, TemplateSendComponent } from './graph'

type TemplateSlot = { key: string; component: 'body' | 'header' | 'button'; parameter: string; index?: number }

export function templateSlots(template: ApprovedTemplate): TemplateSlot[] | null {
  const slots: TemplateSlot[] = []
  for (const component of template.components) {
    if (component.type === 'BODY' || (component.type === 'HEADER' && component.format === 'TEXT')) {
      const type = component.type === 'BODY' ? 'body' : 'header'
      const parameters = [...new Set([...component.text?.matchAll(/\{\{([\w]+)\}\}/g) ?? []].map((m) => m[1]))]
      if (parameters.every((parameter) => /^\d+$/.test(parameter))) {
        parameters.sort((left, right) => Number(left) - Number(right))
      }
      for (const parameter of parameters) slots.push({ key: `${type}:${parameter}`, component: type, parameter })
    } else if (component.type === 'HEADER' && ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(component.format ?? '')) {
      slots.push({ key: 'header:media', component: 'header', parameter: component.format!.toLowerCase() })
    } else if (component.type === 'BUTTONS') {
      for (const [index, button] of (component.buttons ?? []).entries()) {
        if (button.type === 'URL' && button.url?.includes('{{1}}')) {
          slots.push({ key: `button:${index}`, component: 'button', parameter: '1', index })
        } else if (!['URL', 'PHONE_NUMBER', 'QUICK_REPLY'].includes(button.type)) {
          return null
        }
      }
    } else if (component.type !== 'FOOTER') {
      return null
    }
  }
  return slots
}

export function renderTemplate(template: ApprovedTemplate, values: Record<string, string>) {
  return template.components.flatMap((component) => {
    if (!component.text) return []
    const type = component.type.toLowerCase()
    return [component.text.replace(/\{\{([\w]+)\}\}/g, (placeholder, key) =>
      values[`${type}:${key}`] || placeholder
    )]
  }).join('\n')
}

export function templateComponents(template: ApprovedTemplate, values: Record<string, string>) {
  const slots = templateSlots(template)
  if (!slots) return null
  const components: TemplateSendComponent[] = []
  for (const slot of slots) {
    const text = typeof values[slot.key] === 'string' ? values[slot.key].trim() : ''
    if (!text || text.length > 1024) return null
    if (slot.component === 'button') {
      components.push({ type: 'button', sub_type: 'url', index: String(slot.index), parameters: [{ type: 'text', text }] })
      continue
    }
    let component = components.find((entry) => entry.type === slot.component)
    if (!component) {
      component = { type: slot.component, parameters: [] }
      components.push(component)
    }
    if (slot.key === 'header:media') {
      try {
        if (new URL(text).protocol !== 'https:') return null
      } catch {
        return null
      }
      component.parameters.push({ type: slot.parameter, [slot.parameter]: { link: text } })
    } else {
      component.parameters.push({
        type: 'text', text,
        ...(/^\d+$/.test(slot.parameter) ? {} : { parameter_name: slot.parameter }),
      })
    }
  }
  return components
}

export function customerWindowEnds(lastInbound: string | null | undefined) {
  return lastInbound ? Date.parse(lastInbound) + 24 * 60 * 60 * 1000 : 0
}
