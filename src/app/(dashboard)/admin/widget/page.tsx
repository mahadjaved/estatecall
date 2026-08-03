'use client'

import { useState, useEffect, useCallback } from 'react'
import {
  Code,
  Copy,
  Check,
  Globe,
  ExternalLink,
  HelpCircle,
  RotateCcw,
  Terminal,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useDeepLinkTab } from '@/hooks/use-deep-link-action'
import { useWebsiteEnabled } from '@/hooks/use-website-enabled'
import { getAccessibleBusiness } from '@/lib/business/access'
import { WidgetAppearance } from './widget-appearance'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from '@/components/ui/hover-card'

type Framework = 'html' | 'react' | 'nextjs' | 'vue'

interface Business {
  slug: string
  name: string
}

function getCode(
  framework: Framework,
  widgetUrl: string,
  businessName: string
): string {
  switch (framework) {
    case 'html':
      return `<!-- ${businessName} AI Chatbot Widget -->
<!-- Paste this before </body> in your HTML file -->
<div id="estatecall-chatbot"></div>
<script>
  (function() {
    function mount() {
      var iframe = document.createElement('iframe');
      iframe.src = '${widgetUrl}';
      iframe.style.cssText = 'position:fixed;bottom:20px;right:20px;width:400px;height:600px;border:none;border-radius:16px;box-shadow:0 8px 32px rgba(0,0,0,0.15);z-index:999999;display:none;';
      iframe.allow = 'microphone';
      iframe.title = '${businessName} AI Assistant';

      var toggle = document.createElement('button');
      toggle.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>';
      toggle.style.cssText = 'position:fixed;bottom:20px;right:20px;width:56px;height:56px;border-radius:50%;background:#1a3a2a;color:white;border:none;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,0.2);z-index:999998;display:flex;align-items:center;justify-content:center;transition:transform 0.2s;';

      var isOpen = false;
      toggle.onclick = function() {
        isOpen = !isOpen;
        iframe.style.display = isOpen ? 'block' : 'none';
        toggle.style.transform = isOpen ? 'scale(0.9)' : 'scale(1)';
      };

      document.body.appendChild(iframe);
      document.body.appendChild(toggle);
    }

    // Safe even if the snippet is injected before <body> exists.
    if (document.body) {
      mount();
    } else {
      document.addEventListener('DOMContentLoaded', mount);
    }
  })();
</script>`
    case 'react':
      return `// ${businessName} AI Chatbot Widget
import { useState } from 'react';

export default function ChatWidget() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      {isOpen && (
        <iframe
          src="${widgetUrl}"
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            width: 400,
            height: 600,
            border: 'none',
            borderRadius: 16,
            boxShadow: '0 8px 32px rgba(0,0,0,0.15)',
            zIndex: 999999,
          }}
          allow="microphone"
          title="${businessName} AI Assistant"
        />
      )}
      <button
        onClick={() => setIsOpen(!isOpen)}
        style={{
          position: 'fixed',
          bottom: 20,
          right: 20,
          width: 56,
          height: 56,
          borderRadius: '50%',
          background: '#1a3a2a',
          color: 'white',
          border: 'none',
          cursor: 'pointer',
          boxShadow: '0 4px 16px rgba(0,0,0,0.2)',
          zIndex: 999998,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transform: isOpen ? 'scale(0.9)' : 'scale(1)',
          transition: 'transform 0.2s',
        }}
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
        </svg>
      </button>
    </>
  );
}`
    case 'nextjs':
      return `// ${businessName} AI Chatbot Widget
// Add this component to your layout.tsx or any page
'use client';

import { useState } from 'react';

export default function ChatWidget() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      {isOpen && (
        <iframe
          src="${widgetUrl}"
          className="fixed bottom-5 right-5 rounded-2xl shadow-2xl z-[999999]"
          style={{ width: 400, height: 600, border: 'none' }}
          allow="microphone"
          title="${businessName} AI Assistant"
        />
      )}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="fixed bottom-5 right-5 w-14 h-14 rounded-full bg-[#1a3a2a] text-white flex items-center justify-center shadow-lg hover:shadow-xl transition-all z-[999998]"
        style={{ transform: isOpen ? 'scale(0.9)' : 'scale(1)' }}
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
        </svg>
      </button>
    </>
  );
}

// Usage: import ChatWidget from '@/components/ChatWidget';
// Then add <ChatWidget /> in your layout.tsx`
    case 'vue':
      return `<!-- ${businessName} AI Chatbot Widget -->
<!-- Add this component to your App.vue or any page -->
<template>
  <div>
    <iframe
      v-if="isOpen"
      src="${widgetUrl}"
      :style="{
        position: 'fixed',
        bottom: '20px',
        right: '20px',
        width: '400px',
        height: '600px',
        border: 'none',
        borderRadius: '16px',
        boxShadow: '0 8px 32px rgba(0,0,0,0.15)',
        zIndex: 999999,
      }"
      allow="microphone"
      title="${businessName} AI Assistant"
    />
    <button
      @click="isOpen = !isOpen"
      :style="{
        position: 'fixed',
        bottom: '20px',
        right: '20px',
        width: '56px',
        height: '56px',
        borderRadius: '50%',
        background: '#1a3a2a',
        color: 'white',
        border: 'none',
        cursor: 'pointer',
        boxShadow: '0 4px 16px rgba(0,0,0,0.2)',
        zIndex: 999998,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transform: isOpen ? 'scale(0.9)' : 'scale(1)',
        transition: 'transform 0.2s',
      }"
    >
      <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
      </svg>
    </button>
  </div>
</template>

<script setup>
import { ref } from 'vue';
const isOpen = ref(false);
</script>`
  }
}

const tabs: { id: Framework; label: string }[] = [
  { id: 'html', label: 'HTML' },
  { id: 'react', label: 'React' },
  { id: 'nextjs', label: 'Next.js' },
  { id: 'vue', label: 'Vue' },
]

const FRAMEWORK_IDS = tabs.map((t) => t.id) as readonly Framework[]

export default function WidgetPage() {
  const [business, setBusiness] = useState<Business | null>(null)
  const [loading, setLoading] = useState(true)
  const { websiteEnabled } = useWebsiteEnabled()
  const [activeTab, setActiveTab] = useState<Framework>('html')

  // Global search can deep-link straight to a framework's snippet.
  useDeepLinkTab<Framework>(FRAMEWORK_IDS, setActiveTab)
  const [copied, setCopied] = useState(false)
  const [widgetOrigin, setWidgetOrigin] = useState('')
  const [previewKey, setPreviewKey] = useState(0)

  useEffect(() => {
    setWidgetOrigin(window.location.origin)
  }, [])

  const fetchData = useCallback(async () => {
    const supabase = createClient()
    if (!supabase) {
      setLoading(false)
      return
    }
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser()
    if (!authUser) {
      setLoading(false)
      return
    }

    const biz = await getAccessibleBusiness(supabase, authUser, 'id, slug, name')

    if (biz) {
      setBusiness({ slug: biz.slug || '', name: biz.name })
    }

    setLoading(false)
  }, [])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  // The embed snippets iframe this URL, so it stays the plain full-bleed
  // page — the host page supplies the launcher and the panel frame.
  // A public widget is always tenant-scoped. The slug is intentionally part
  // of the iframe URL rather than inferred from an anonymous request: an
  // unpublished built-in site is not readable through public RLS, while the
  // external-site widget must still work.
  const widgetUrl = business
    ? `${widgetOrigin}/chat/${encodeURIComponent(business.slug)}`
    : ''

  // The admin preview opens a real tab, so it asks for the floating variant
  // to show the launcher-and-panel a visitor would actually get.
  const previewUrl = business
    ? `${widgetOrigin}/chat/${encodeURIComponent(business.slug)}?mode=floating`
    : ''

  const currentCode = business
    ? getCode(activeTab, widgetUrl, business.name)
    : ''

  const handleCopy = async () => {
    if (!currentCode) return
    await navigator.clipboard.writeText(currentCode)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  if (loading) {
    return (
      <div className="space-y-6 animate-fade-in">
        <div>
          <h1
            className="text-xl font-bold"
            style={{ color: 'var(--text-1)' }}
          >
            Embed Widget
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>
            Get the code to embed the AI chatbot on your website
          </p>
        </div>
        <div className="space-y-4">
          <div className="card-surface p-5">
            <div className="w-48 h-5 rounded shimmer-bg mb-4" />
            <div className="space-y-3">
              <div className="w-full h-9 rounded shimmer-bg" />
              <div className="w-full h-9 rounded shimmer-bg" />
            </div>
          </div>
          <div className="card-surface p-5">
            <div className="w-full h-10 rounded shimmer-bg mb-4" />
            <div className="w-full h-64 rounded shimmer-bg" />
          </div>
        </div>
      </div>
    )
  }

  if (!business) {
    return (
      <div className="space-y-6 animate-fade-in">
        <div>
          <h1
            className="text-xl font-bold"
            style={{ color: 'var(--text-1)' }}
          >
            Embed Widget
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>
            Get the code to embed the AI chatbot on your website
          </p>
        </div>
        <div className="card-surface p-8 text-center">
          <Globe
            className="w-10 h-10 mx-auto mb-3"
            style={{ color: 'var(--text-4)' }}
          />
          <p
            className="text-[13px] font-medium"
            style={{ color: 'var(--text-3)' }}
          >
            No business found
          </p>
          <p className="text-[12px] mt-1" style={{ color: 'var(--text-4)' }}>
            Complete your business setup in Settings first
          </p>
        </div>
      </div>
    )
  }

  const frameworkTabs = (
    <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as Framework)}>
      <TabsList>
        {tabs.map((tab) => (
          <TabsTrigger key={tab.id} value={tab.id} className="gap-1.5">
            <Code className="size-3.5" />
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )

  const codePanel = (
    <div className="space-y-4">
      {frameworkTabs}

      <div className="rounded-xl border">
        <div className="flex items-center justify-between border-b px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Terminal className="size-3.5 text-muted-foreground" />
            <span className="text-sm font-medium">
              {tabs.find((t) => t.id === activeTab)?.label} embed code
            </span>
          </div>
          <Button variant="ghost" size="sm" onClick={handleCopy} className="gap-1.5">
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <pre
          className="overflow-x-auto p-4 text-xs leading-relaxed"
          style={{ background: 'var(--bg-code)', color: 'var(--text-code)' }}
        >
          <code>{currentCode}</code>
        </pre>
      </div>
    </div>
  )

  // Live preview. The widget is framed rather than described: it is the real
  // tenant-scoped /chat/[slug] route in floating mode, so the launcher, the
  // panel and the saved appearance are exactly what a visitor gets. It is frameable from any
  // origin (X-Frame-Options is relaxed for it in next.config.mjs) so both the
  // same-origin preview here and external customer sites can embed it.
  //
  // `previewKey` remounts the frame so a fresh load picks up settings saved in
  // the Customize tab — the iframe has its own document and will not re-render
  // when this page's state changes.
  const previewPanel = (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          The real widget, with your saved appearance. Click the launcher to open it.
        </p>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setPreviewKey((n) => n + 1)}
            className="gap-1.5"
          >
            <RotateCcw className="size-3.5" />
            Reload
          </Button>
          <Button variant="ghost" size="sm" asChild className="gap-1.5">
            <a href={previewUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="size-3.5" />
              Open in new tab
            </a>
          </Button>
        </div>
      </div>

      {/* The chequerboard reads as "your site goes here", so the floating
          launcher is legible against it in both widget themes. */}
      <div
        className="relative h-[620px] overflow-hidden rounded-xl border"
        style={{
          backgroundImage:
            'linear-gradient(45deg, hsl(var(--muted)) 25%, transparent 25%), linear-gradient(-45deg, hsl(var(--muted)) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, hsl(var(--muted)) 75%), linear-gradient(-45deg, transparent 75%, hsl(var(--muted)) 75%)',
          backgroundSize: '24px 24px',
          backgroundPosition: '0 0, 0 12px, 12px -12px, -12px 0px',
        }}
      >
        <iframe
          key={previewKey}
          src={previewUrl}
          title="Widget preview"
          className="size-full border-0 bg-transparent"
        />
      </div>
    </div>
  )

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight">Embed Widget</h1>
        <p className="text-muted-foreground">
          Get the code to embed the AI chatbot on your website.
        </p>
      </div>

      {/* Two shapes for this page. With the builder on the widget inherits the
          site template, so Customize would do nothing and only Code / Preview
          are offered. With it off, Customize leads — and "How it works" moves
          into a hover card so the steps stop occupying a full card above the
          thing they describe. */}
      <Tabs defaultValue={websiteEnabled ? 'code' : 'customize'}>
        <div className="flex items-center justify-between gap-3">
          <TabsList>
            {!websiteEnabled && <TabsTrigger value="customize">Customize</TabsTrigger>}
            <TabsTrigger value="code">Code</TabsTrigger>
            <TabsTrigger value="preview">Preview</TabsTrigger>
          </TabsList>

          {!websiteEnabled && (
            <HoverCard openDelay={100}>
              <HoverCardTrigger asChild>
                <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground">
                  <HelpCircle className="size-4" />
                  Help
                </Button>
              </HoverCardTrigger>
              <HoverCardContent align="end" className="w-80">
                <p className="mb-3 text-sm font-medium">How it works</p>
                <ol className="space-y-3">
                  {[
                    ['Choose framework', 'Pick the framework your site uses under the Code tab.'],
                    ['Copy the code', 'Use the copy button to grab the embed snippet.'],
                    ['Paste & deploy', 'Drop it into your site. A floating chat button appears.'],
                  ].map(([title, detail], index) => (
                    <li key={title} className="flex gap-2.5">
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">
                        {index + 1}
                      </span>
                      <span className="space-y-0.5">
                        <span className="block text-sm font-medium">{title}</span>
                        <span className="block text-sm text-muted-foreground">{detail}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              </HoverCardContent>
            </HoverCard>
          )}
        </div>

        {!websiteEnabled && (
          <TabsContent value="customize" className="mt-4">
            <WidgetAppearance businessName={business.name} />
          </TabsContent>
        )}

        <TabsContent value="code" className="mt-4">
          {codePanel}
        </TabsContent>

        <TabsContent value="preview" className="mt-4">
          {previewPanel}
        </TabsContent>
      </Tabs>
    </div>
  )
}
