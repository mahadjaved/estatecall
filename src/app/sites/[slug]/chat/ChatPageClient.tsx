'use client'

import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import ChatWidget from '@/app/sites/[slug]/chat-widget'

function ChatPageClient({ business, website }: { business: { name: string; slug: string }; website: any }) {
  const template = website?.template || 'atelier'
  const dark = template === 'noir' || template === 'pulse'
  const bg = dark ? '#121110' : '#FAFAF8'
  const text = dark ? '#F2EFE9' : '#1C1B19'
  const accent = website?.primary_color || '#9A7B4F'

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
          href={`/sites/${business.slug}`}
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
