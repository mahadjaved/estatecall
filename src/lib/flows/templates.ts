import type { FlowTemplate } from './types'

/**
 * Starter flows.
 *
 * Each template is fully valid on creation — every edge resolves and every
 * branch terminates — so a user can pick one and hit Activate without editing
 * anything. They double as worked examples of each node type.
 */
const templates: FlowTemplate[] = [
  {
    slug: 'lead-qualifier',
    name: 'Lead qualification',
    description: 'Greets a new WhatsApp lead, works out whether they want to buy, rent, or sell, captures a budget, then tags and hands off.',
    icon: 'UserPlus',
    trigger_type: 'keyword',
    trigger_config: { keywords: ['hi', 'hello', 'interested', 'property'], match_type: 'contains' },
    entry_node_id: 'welcome',
    nodes: [
      {
        node_key: 'welcome',
        node_type: 'send_buttons',
        config: {
          text: 'Hi{{contact.name}}! Thanks for reaching out. What can we help you with today?',
          buttons: [
            { reply_id: 'buy', title: 'Buying', next_node_key: 'ask_budget' },
            { reply_id: 'rent', title: 'Renting', next_node_key: 'ask_budget' },
            { reply_id: 'sell', title: 'Selling', next_node_key: 'tag_seller' },
          ],
        },
      },
      {
        node_key: 'ask_budget',
        node_type: 'collect_input',
        config: {
          prompt: 'Great! What budget range are you working with?',
          variable_name: 'budget',
          validation: 'any',
          next_node_key: 'ask_area',
        },
      },
      {
        node_key: 'ask_area',
        node_type: 'collect_input',
        config: {
          prompt: 'And which area or neighbourhood are you interested in?',
          variable_name: 'area',
          validation: 'any',
          next_node_key: 'tag_buyer',
        },
      },
      { node_key: 'tag_buyer', node_type: 'set_tag', config: { action: 'add', tag: 'qualified-lead', next_node_key: 'summary' } },
      {
        node_key: 'summary',
        node_type: 'send_message',
        config: {
          text: 'Perfect — budget {{vars.budget}} around {{vars.area}}. Let me get a specialist to pull some options for you.',
          next_node_key: 'handoff',
        },
      },
      { node_key: 'tag_seller', node_type: 'set_tag', config: { action: 'add', tag: 'seller-lead', next_node_key: 'handoff' } },
      {
        node_key: 'handoff',
        node_type: 'handoff',
        config: { message: 'A property specialist will reply here shortly. 👋', note: 'Qualified via WhatsApp flow' },
      },
    ],
  },

  {
    slug: 'viewing-booking',
    name: 'Book a viewing',
    description: 'Captures which property the client wants to see plus their preferred day and contact email, then hands off to your team to confirm.',
    icon: 'CalendarCheck',
    trigger_type: 'keyword',
    trigger_config: { keywords: ['viewing', 'tour', 'visit', 'book', 'appointment'], match_type: 'contains' },
    entry_node_id: 'ask_listing',
    nodes: [
      {
        node_key: 'ask_listing',
        node_type: 'collect_input',
        config: {
          prompt: 'Happy to arrange a viewing! Which property would you like to see? An address, listing title, or link all work.',
          variable_name: 'listing',
          validation: 'any',
          next_node_key: 'ask_day',
        },
      },
      {
        node_key: 'ask_day',
        node_type: 'send_list',
        config: {
          text: 'When suits you best?',
          button_label: 'Pick a time',
          sections: [
            {
              title: 'Availability',
              rows: [
                { reply_id: 'weekday_am', title: 'Weekday morning', description: 'Mon–Fri before noon', next_node_key: 'ask_email' },
                { reply_id: 'weekday_pm', title: 'Weekday afternoon', description: 'Mon–Fri after noon', next_node_key: 'ask_email' },
                { reply_id: 'weekend', title: 'Weekend', description: 'Saturday or Sunday', next_node_key: 'ask_email' },
              ],
            },
          ],
        },
      },
      {
        node_key: 'ask_email',
        node_type: 'collect_input',
        config: {
          prompt: 'What email should we send the confirmation to?',
          variable_name: 'email',
          validation: 'email',
          next_node_key: 'tag_viewing',
        },
      },
      { node_key: 'tag_viewing', node_type: 'set_tag', config: { action: 'add', tag: 'viewing-requested', next_node_key: 'confirm' } },
      {
        node_key: 'confirm',
        node_type: 'send_message',
        config: {
          text: 'Thanks! We have your request for {{vars.listing}} and will confirm the exact slot at {{vars.email}} shortly.',
          next_node_key: 'handoff',
        },
      },
      { node_key: 'handoff', node_type: 'handoff', config: { message: 'Our team is confirming availability now.', note: 'Viewing request from WhatsApp flow' } },
    ],
  },

  {
    slug: 'faq-menu',
    name: 'FAQ menu',
    description: 'A self-serve menu answering the questions you get most, with an escape hatch to a human at every step.',
    icon: 'HelpCircle',
    trigger_type: 'keyword',
    trigger_config: { keywords: ['help', 'info', 'question', 'faq'], match_type: 'contains' },
    entry_node_id: 'menu',
    nodes: [
      {
        node_key: 'menu',
        node_type: 'send_list',
        config: {
          text: 'What would you like to know?',
          button_label: 'Browse topics',
          sections: [
            {
              title: 'Common questions',
              rows: [
                { reply_id: 'hours', title: 'Opening hours', description: 'When our team is available', next_node_key: 'answer_hours' },
                { reply_id: 'fees', title: 'Fees & commission', description: 'What we charge', next_node_key: 'answer_fees' },
                { reply_id: 'process', title: 'Buying process', description: 'How a purchase works', next_node_key: 'answer_process' },
                { reply_id: 'agent', title: 'Talk to an agent', description: 'Speak to a human', next_node_key: 'handoff' },
              ],
            },
          ],
        },
      },
      {
        node_key: 'answer_hours',
        node_type: 'send_message',
        config: { text: 'Our team is available Monday to Friday, 9am–6pm, and Saturdays 10am–4pm.', next_node_key: 'anything_else' },
      },
      {
        node_key: 'answer_fees',
        node_type: 'send_message',
        config: { text: 'Buyers pay no fee to us. For sellers, our commission is agreed up front before listing — no hidden costs.', next_node_key: 'anything_else' },
      },
      {
        node_key: 'answer_process',
        node_type: 'send_message',
        config: { text: 'It runs: viewing → offer → agreement → paperwork → completion. We guide you through each stage.', next_node_key: 'anything_else' },
      },
      {
        node_key: 'anything_else',
        node_type: 'send_buttons',
        config: {
          text: 'Anything else I can help with?',
          buttons: [
            { reply_id: 'more', title: 'Back to menu', next_node_key: 'menu' },
            { reply_id: 'human', title: 'Talk to an agent', next_node_key: 'handoff' },
            { reply_id: 'done', title: "That's all", next_node_key: 'end' },
          ],
        },
      },
      { node_key: 'handoff', node_type: 'handoff', config: { message: 'Connecting you with an agent now — one moment.', note: 'Requested human from FAQ flow' } },
      { node_key: 'end', node_type: 'end', config: { message: 'Happy to help. Message us any time! 🏡' } },
    ],
  },

  {
    slug: 'listing-followup',
    name: 'Viewing follow-up',
    description: 'Waits a day after a viewing, asks how it went, and routes interested clients to your team while tagging the rest.',
    icon: 'Home',
    trigger_type: 'manual',
    trigger_config: {},
    entry_node_id: 'wait',
    nodes: [
      { node_key: 'wait', node_type: 'delay', config: { minutes: 1440, next_node_key: 'ask_feedback' } },
      {
        node_key: 'ask_feedback',
        node_type: 'send_buttons',
        config: {
          text: 'Hi{{contact.name}}, how did the viewing go? Any thoughts on the property?',
          buttons: [
            { reply_id: 'loved', title: 'Loved it', next_node_key: 'tag_hot' },
            { reply_id: 'maybe', title: 'Still deciding', next_node_key: 'tag_warm' },
            { reply_id: 'no', title: 'Not for me', next_node_key: 'tag_cold' },
          ],
        },
      },
      { node_key: 'tag_hot', node_type: 'set_tag', config: { action: 'add', tag: 'hot-lead', next_node_key: 'handoff' } },
      { node_key: 'tag_warm', node_type: 'set_tag', config: { action: 'add', tag: 'warm-lead', next_node_key: 'offer_more' } },
      { node_key: 'tag_cold', node_type: 'set_tag', config: { action: 'add', tag: 'not-interested', next_node_key: 'offer_more' } },
      {
        node_key: 'offer_more',
        node_type: 'send_message',
        config: { text: 'No problem at all — we will keep an eye out and send you similar listings as they come up.', next_node_key: 'end' },
      },
      { node_key: 'handoff', node_type: 'handoff', config: { message: 'Wonderful! Let me get your agent to talk through next steps.', note: 'Positive viewing feedback' } },
      { node_key: 'end', node_type: 'end', config: { message: 'Thanks for the feedback! 🏡' } },
    ],
  },

  {
    slug: 'welcome-greeting',
    name: 'First-contact welcome',
    description: 'A short, friendly welcome for anyone messaging your number for the first time, ending in a human handoff.',
    icon: 'MessageSquare',
    trigger_type: 'first_inbound_message',
    trigger_config: {},
    entry_node_id: 'greet',
    nodes: [
      {
        node_key: 'greet',
        node_type: 'send_message',
        config: { text: 'Thanks for messaging us! 👋 We help clients buy, sell, and rent property.', next_node_key: 'ask_name' },
      },
      {
        node_key: 'ask_name',
        node_type: 'collect_input',
        config: { prompt: 'Who am I speaking with?', variable_name: 'name', validation: 'any', next_node_key: 'tag_new' },
      },
      { node_key: 'tag_new', node_type: 'set_tag', config: { action: 'add', tag: 'new-contact', next_node_key: 'handoff' } },
      { node_key: 'handoff', node_type: 'handoff', config: { message: 'Lovely to meet you, {{vars.name}}! One of our team will be right with you.', note: 'New WhatsApp contact' } },
    ],
  },
]

export function getFlowTemplates(): FlowTemplate[] {
  return templates
}

export function getFlowTemplate(slug: string): FlowTemplate | undefined {
  return templates.find((template) => template.slug === slug)
}
