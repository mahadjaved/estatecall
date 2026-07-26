import type { FlowTemplate } from './types'

const templates: FlowTemplate[] = [
  {
    slug: 'lead-qualifier',
    name: 'Lead qualification assistant',
    description: 'Greets a new WhatsApp lead, asks what they want, captures budget, then hands qualified buyers to your team.',
    icon: 'UserPlus',
    trigger_type: 'keyword',
    trigger_config: { keywords: ['hi', 'hello', 'interested', 'property'] },
    entry_node_id: 'welcome',
    nodes: [
      {
        node_key: 'welcome',
        node_type: 'send_buttons',
        config: {
          text: 'Thanks for reaching out to EstateCall. How can we help today?',
          buttons: [
            { reply_id: 'buy', title: 'Buy', next_node_key: 'budget' },
            { reply_id: 'rent', title: 'Rent', next_node_key: 'budget' },
            { reply_id: 'sell', title: 'Sell', next_node_key: 'handoff' },
          ],
        },
      },
      { node_key: 'budget', node_type: 'collect_input', config: { prompt: 'Great — what budget range should we search within?', variable_name: 'budget', next_node_key: 'handoff' } },
      { node_key: 'handoff', node_type: 'handoff', config: { message: 'Perfect. A property specialist will review this and reply shortly.' } },
    ],
  },
  {
    slug: 'viewing-booking',
    name: 'Viewing booking flow',
    description: 'Lets a client choose a listing interest, captures preferred day/time, and sends a handoff note to your team.',
    icon: 'MessageSquare',
    trigger_type: 'keyword',
    trigger_config: { keywords: ['viewing', 'tour', 'visit', 'book'] },
    entry_node_id: 'ask_listing',
    nodes: [
      { node_key: 'ask_listing', node_type: 'collect_input', config: { prompt: 'Which property would you like to view? Send the address, listing title, or link.', variable_name: 'listing', next_node_key: 'ask_time' } },
      { node_key: 'ask_time', node_type: 'collect_input', config: { prompt: 'What day and time works best for you?', variable_name: 'time', next_node_key: 'confirm' } },
      { node_key: 'confirm', node_type: 'send_message', config: { text: 'Thanks — we received your viewing request for {{vars.listing}} at {{vars.time}}.', next_node_key: 'handoff' } },
      { node_key: 'handoff', node_type: 'handoff', config: { message: 'A team member will confirm availability shortly.' } },
    ],
  },
  {
    slug: 'faq-menu',
    name: 'Property FAQ menu',
    description: 'A self-serve menu for common buyer and renter questions before escalating to a human.',
    icon: 'HelpCircle',
    trigger_type: 'keyword',
    trigger_config: { keywords: ['faq', 'questions', 'help'] },
    entry_node_id: 'menu',
    nodes: [
      {
        node_key: 'menu',
        node_type: 'send_list',
        config: {
          text: 'What would you like to know?',
          button_label: 'Choose topic',
          sections: [
            {
              title: 'Popular questions',
              rows: [
                { reply_id: 'fees', title: 'Fees', description: 'Commission and service fees', next_node_key: 'fees' },
                { reply_id: 'mortgage', title: 'Mortgage', description: 'Financing and approvals', next_node_key: 'mortgage' },
                { reply_id: 'human', title: 'Talk to agent', next_node_key: 'handoff' },
              ],
            },
          ],
        },
      },
      { node_key: 'fees', node_type: 'send_message', config: { text: 'Fees vary by transaction type. Share your property goal and our team can give exact numbers.', next_node_key: 'handoff' } },
      { node_key: 'mortgage', node_type: 'send_message', config: { text: 'We can connect you with trusted mortgage partners and help you shortlist properties within approval limits.', next_node_key: 'handoff' } },
      { node_key: 'handoff', node_type: 'handoff', config: { message: 'An agent will continue from here.' } },
    ],
  },
]

export function listFlowTemplates() {
  return templates
}

export function getFlowTemplate(slug: string) {
  return templates.find((template) => template.slug === slug) || null
}
