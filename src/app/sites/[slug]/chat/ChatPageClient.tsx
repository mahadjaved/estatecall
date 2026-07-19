'use client'

import ChatWidget from '@/app/sites/[slug]/chat-widget'

function ChatPageClient({ business, website }: { business: { name: string; slug: string }; website: any }) {
  return (
    <div style={{ width: '100vw', height: '100vh', overflow: 'hidden' }}>
      <ChatWidget
        businessName={business.name}
        businessSlug={business.slug}
        primaryColor={website?.primary_color || '#1a3a2a'}
        secondaryColor={website?.secondary_color || '#0f2547'}
        isPulse={website?.is_pulse ?? true}
        cardBg={website?.card_bg || '#ffffff'}
        textColor={website?.text_color || '#1a1a1a'}
        font={website?.font || 'Inter'}
        defaultOpen
        fullPage
      />
    </div>
  )
}

export default ChatPageClient
