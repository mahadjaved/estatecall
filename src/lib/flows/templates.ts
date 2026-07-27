/**
 * Starter flow templates.
 *
 * Ported from wacrm's `src/lib/flows/templates.ts`, retargeted to
 * EstateCall's domain (viewings, listings, qualification) and extended
 * to use the extra node types this port adds.
 *
 * Each template is a plain object in exactly the shape `POST /api/flows`
 * accepts, keyed by a stable `slug`. Cloning creates a new `flows` row
 * plus its `flow_nodes`; `node_key`s are copied verbatim because they
 * are stable strings, not UUIDs, so cloning never has to rewrite edge
 * references inside JSONB.
 *
 * A static module rather than a DB-backed gallery: the set changes with
 * code releases rather than data, it stays portable across self-hosted
 * instances without a migration, and adding one is a source edit.
 */

import type { FlowNodeType, FlowTriggerType } from './types'

export interface FlowTemplateNode {
  node_key: string
  node_type: FlowNodeType
  config: Record<string, unknown>
}

export interface FlowTemplate {
  slug: string
  name: string
  description: string
  trigger_type: FlowTriggerType
  trigger_config: Record<string, unknown>
  entry_node_key: string
  nodes: FlowTemplateNode[]
}

// ============================================================
// 1. Welcome menu — routes a new enquiry to the right path.
// ============================================================
const WELCOME_MENU: FlowTemplate = {
  slug: 'welcome_menu',
  name: 'Welcome menu',
  description:
    "Greets a contact on their first message and routes them to buying, renting, or a human agent.",
  trigger_type: 'first_inbound_message',
  trigger_config: {},
  entry_node_key: 'start',
  nodes: [
    { node_key: 'start', node_type: 'start', config: { next_node_key: 'welcome' } },
    {
      node_key: 'welcome',
      node_type: 'send_buttons',
      config: {
        text: 'Hi! Thanks for getting in touch. What can we help you with today?',
        footer_text: 'Tap an option below',
        buttons: [
          { reply_id: 'buying', title: 'Buying', next_node_key: 'ask_budget' },
          { reply_id: 'renting', title: 'Renting', next_node_key: 'ask_budget' },
          { reply_id: 'agent', title: 'Talk to an agent', next_node_key: 'handoff' },
        ],
      },
    },
    {
      node_key: 'ask_budget',
      node_type: 'collect_input',
      config: {
        prompt_text: "Great — what's your budget? You can give a range.",
        var_key: 'budget',
        validation: 'any',
        next_node_key: 'ask_area',
      },
    },
    {
      node_key: 'ask_area',
      node_type: 'collect_input',
      config: {
        prompt_text: 'Which area or neighbourhood are you interested in?',
        var_key: 'area',
        validation: 'any',
        next_node_key: 'thanks',
      },
    },
    {
      node_key: 'thanks',
      node_type: 'send_message',
      config: {
        text: "Thanks! We're looking for properties around {{vars.area}} within {{vars.budget}}. An agent will follow up shortly.",
        next_node_key: 'handoff',
      },
    },
    {
      node_key: 'handoff',
      node_type: 'handoff',
      config: { note: 'Qualified via the welcome menu: {{vars.area}} / {{vars.budget}}' },
    },
  ],
}

// ============================================================
// 2. Viewing request — books a viewing and opens a ticket.
// ============================================================
const VIEWING_REQUEST: FlowTemplate = {
  slug: 'viewing_request',
  name: 'Viewing request',
  description:
    'Triggered by the word "viewing". Collects the property and preferred time, then opens a ticket for the team.',
  trigger_type: 'keyword',
  trigger_config: { keywords: ['viewing', 'visit', 'see the property'], match_type: 'contains' },
  entry_node_key: 'start',
  nodes: [
    { node_key: 'start', node_type: 'start', config: { next_node_key: 'ask_property' } },
    {
      node_key: 'ask_property',
      node_type: 'collect_input',
      config: {
        prompt_text: "Happy to arrange a viewing. Which property are you interested in?",
        var_key: 'property',
        validation: 'any',
        next_node_key: 'ask_time',
      },
    },
    {
      node_key: 'ask_time',
      node_type: 'collect_input',
      config: {
        prompt_text: 'When would suit you best? For example "Saturday morning".',
        var_key: 'preferred_time',
        validation: 'any',
        next_node_key: 'open_ticket',
      },
    },
    {
      node_key: 'open_ticket',
      node_type: 'create_ticket',
      config: {
        subject: 'Viewing request: {{vars.property}}',
        message: 'Requested viewing for {{vars.property}}, preferred time {{vars.preferred_time}}.',
        next_node_key: 'confirm',
      },
    },
    {
      node_key: 'confirm',
      node_type: 'send_message',
      config: {
        text: "Perfect — we've logged your request for {{vars.property}} around {{vars.preferred_time}}. An agent will confirm the slot with you.",
        next_node_key: 'end',
      },
    },
    { node_key: 'end', node_type: 'end', config: {} },
  ],
}

// ============================================================
// 3. New-lead nurture — waits, follows up, then hands off.
// ============================================================
const LEAD_NURTURE: FlowTemplate = {
  slug: 'lead_nurture',
  name: 'New lead follow-up',
  description:
    'Fires when a contact is created. Sends a welcome, waits a day, checks in, and tags the contact.',
  trigger_type: 'new_contact',
  trigger_config: {},
  entry_node_key: 'start',
  nodes: [
    { node_key: 'start', node_type: 'start', config: { next_node_key: 'welcome' } },
    {
      node_key: 'welcome',
      node_type: 'send_message',
      config: {
        text: "Welcome! We've saved your details. Reply any time and one of our agents will help you find the right property.",
        next_node_key: 'hold',
      },
    },
    {
      node_key: 'hold',
      node_type: 'wait',
      config: { amount: 1, unit: 'days', next_node_key: 'check_in' },
    },
    {
      node_key: 'check_in',
      node_type: 'send_buttons',
      config: {
        text: 'Still looking for a property? We can send you matching listings.',
        buttons: [
          { reply_id: 'yes', title: 'Yes please', next_node_key: 'handoff' },
          { reply_id: 'no', title: 'Not right now', next_node_key: 'close' },
        ],
      },
    },
    {
      node_key: 'close',
      node_type: 'send_message',
      config: {
        text: 'No problem — message us whenever you are ready.',
        next_node_key: 'end',
      },
    },
    {
      node_key: 'handoff',
      node_type: 'handoff',
      config: { note: 'Lead re-engaged from the nurture flow.' },
    },
    { node_key: 'end', node_type: 'end', config: {} },
  ],
}

export const FLOW_TEMPLATES: FlowTemplate[] = [WELCOME_MENU, VIEWING_REQUEST, LEAD_NURTURE]

export function getTemplate(slug: string): FlowTemplate | null {
  return FLOW_TEMPLATES.find((t) => t.slug === slug) ?? null
}
