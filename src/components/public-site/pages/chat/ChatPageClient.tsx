'use client'

import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import ChatWidget from '@/components/public-site/pages/chat-widget'
import ChatWidgetNeutral from '@/components/public-site/pages/chat-widget-neutral'
import { DEFAULT_WIDGET_SETTINGS, type WidgetSettings } from '@/lib/widget/settings'

function ChatPageClient({
  business,
  website,
  floating = false,
  widgetSettings = DEFAULT_WIDGET_SETTINGS,
}: {
  business: { name: string; slug: string }
  website: any
  /** Renders as a corner launcher + panel instead of filling the viewport,
   *  so the admin preview shows what a visitor actually sees on a site. */
  floating?: boolean
  widgetSettings?: WidgetSettings
}) {
  // Two chrome states. With the builder published the concierge inherits the
  // site template's design language so it looks native to that site. With the
  // builder off there is no template to inherit — falling back to Atelier
  // dropped a serif, sand-coloured panel onto whatever site the realtor
  // actually runs — so the neutral shadcn variant is used instead.
  if (website?.is_published === false) {
    return (
      <ChatWidgetNeutral
        businessName={business.name}
        businessSlug={business.slug}
        agentId={website?.agent_id || null}
        defaultOpen={!floating}
        fullPage={!floating}
        settings={widgetSettings}
      />
    )
  }

  const template = website?.template || 'atelier'
  const dark = template === 'noir' || template === 'pulse'
  const bg = dark ? '#121110' : '#FAFAF8'
  const text = dark ? '#F2EFE9' : '#1C1B19'
  const accent = website?.primary_color || '#9A7B4F'

  // Floating preview: no page chrome, just the launcher the visitor would see
  // sitting in the corner of their own site.
  if (floating) {
    return (
      <ChatWidget
        businessName={business.name}
        businessSlug={business.slug}
        primaryColor={accent}
        secondaryColor={website?.secondary_color || '#6E5638'}
        isPulse={dark}
        cardBg={dark ? '#1A1917' : '#FFFFFF'}
        textColor={text}
        font={website?.font || 'Inter'}
        agentId={website?.agent_id || null}
      />
    )
  }

  return (
    <div style={{ width: '100vw', height: '100vh', overflow: 'hidden', background: bg }}>
      {/* Quiet top bar so the full-page concierge still feels like part of the site */}
      <div
        style={{
          position: 'absolute', top: 0, left: 0, right: 0, zIndex: 2147483647,
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '14px 24px', borderBottom: `1px solid ${dark ? '#2A2825' : '#E7E4DD'}`,
          background: bg,
        }}
      >
        <Link
          href={`/`}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '11px', fontWeight: 500, letterSpacing: '0.18em', textTransform: 'uppercase', color: text, textDecoration: 'none' }}
        >
          <ArrowLeft size={14} strokeWidth={1.5} /> Back to site
        </Link>
        <span style={{ fontSize: '11px', letterSpacing: '0.24em', textTransform: 'uppercase', color: accent }}>
          {website?.site_title || business.name}
        </span>
      </div>
      <div style={{ position: 'absolute', top: '53px', left: 0, right: 0, bottom: 0 }}>
        <ChatWidget
          businessName={business.name}
          businessSlug={business.slug}
          primaryColor={accent}
          secondaryColor={website?.secondary_color || '#6E5638'}
          isPulse={dark}
          cardBg={dark ? '#1A1917' : '#FFFFFF'}
          textColor={text}
          font={website?.font || 'Inter'}
          agentId={website?.agent_id || null}
          defaultOpen
          fullPage
        />
      </div>
    </div>
  )
}

export default ChatPageClient
