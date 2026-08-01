'use client'

import { useState, useEffect, useCallback } from 'react'
import {
  Code,
  Copy,
  Check,
  Globe,
  ExternalLink,
  Terminal,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useDeepLinkTab } from '@/hooks/use-deep-link-action'
import { useWebsiteEnabled } from '@/hooks/use-website-enabled'
import { getAccessibleBusiness } from '@/lib/business/access'
import { WidgetAppearance } from './widget-appearance'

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
  const widgetUrl = business
    ? `${widgetOrigin}/chat`
    : ''

  // The admin preview opens a real tab, so it asks for the floating variant
  // to show the launcher-and-panel a visitor would actually get.
  const previewUrl = business
    ? `${widgetOrigin}/chat?mode=floating`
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

      {/* Widget appearance only applies when the built-in website builder is
          off. With it on the widget inherits the site template's design, so
          these controls would do nothing. */}
      {!websiteEnabled && <WidgetAppearance businessName={business.name} />}

      {!websiteEnabled && (
        <div
          className="card-surface p-4 flex items-start gap-3"
          style={{ borderLeft: '3px solid var(--teal-600)' }}
        >
          <Globe className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--teal-600)' }} />
          <div>
            <p className="text-[13px] font-medium" style={{ color: 'var(--text-1)' }}>
              Using your own website — the built-in website builder is off
            </p>
            <p className="text-[12px] mt-1 leading-relaxed" style={{ color: 'var(--text-3)' }}>
              No problem — this widget works independently of the builder. Paste the code below on
              your own site and the AI assistant will answer from the knowledge imported via
              Website Knowledge Import.
            </p>
          </div>
        </div>
      )}

      <div className="card-surface p-5">
        <div className="flex items-center gap-2 mb-3">
          <Globe className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
          <h2
            className="text-[14px] font-semibold"
            style={{ color: 'var(--text-1)' }}
          >
            How it works
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div
            className="p-3 rounded-lg"
            style={{ background: 'var(--bg-raised)' }}
          >
            <div className="flex items-center gap-2 mb-1.5">
              <div
                className="w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold"
                style={{ background: 'var(--teal-600)', color: 'white' }}
              >
                1
              </div>
              <span
                className="text-[12px] font-medium"
                style={{ color: 'var(--text-1)' }}
              >
                Choose Framework
              </span>
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-3)' }}>
              Select the framework your website uses from the tabs below.
            </p>
          </div>
          <div
            className="p-3 rounded-lg"
            style={{ background: 'var(--bg-raised)' }}
          >
            <div className="flex items-center gap-2 mb-1.5">
              <div
                className="w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold"
                style={{ background: 'var(--teal-600)', color: 'white' }}
              >
                2
              </div>
              <span
                className="text-[12px] font-medium"
                style={{ color: 'var(--text-1)' }}
              >
                Copy the Code
              </span>
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-3)' }}>
              Click the copy button to get the embed code snippet.
            </p>
          </div>
          <div
            className="p-3 rounded-lg"
            style={{ background: 'var(--bg-raised)' }}
          >
            <div className="flex items-center gap-2 mb-1.5">
              <div
                className="w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold"
                style={{ background: 'var(--teal-600)', color: 'white' }}
              >
                3
              </div>
              <span
                className="text-[12px] font-medium"
                style={{ color: 'var(--text-1)' }}
              >
                Paste & Deploy
              </span>
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-3)' }}>
              Paste the code into your site. A floating chat button will appear.
            </p>
          </div>
        </div>
      </div>

      <div className="card-surface overflow-hidden">
        <div
          className="flex border-b overflow-x-auto"
          style={{ borderColor: 'hsl(var(--divider))' }}
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className="relative flex items-center gap-2 px-5 py-3 text-[13px] font-medium whitespace-nowrap transition-colors"
              style={{
                color:
                  activeTab === tab.id
                    ? 'var(--text-1)'
                    : 'var(--text-3)',
              }}
            >
              {activeTab === 'html' && tab.id === 'html' && (
                <Code className="w-3.5 h-3.5" />
              )}
              {activeTab === 'react' && tab.id === 'react' && (
                <Code className="w-3.5 h-3.5" />
              )}
              {activeTab === 'nextjs' && tab.id === 'nextjs' && (
                <Code className="w-3.5 h-3.5" />
              )}
              {activeTab === 'vue' && tab.id === 'vue' && (
                <Code className="w-3.5 h-3.5" />
              )}
              {activeTab !== tab.id && (
                <Code className="w-3.5 h-3.5" style={{ color: 'var(--text-4)' }} />
              )}
              {tab.label}
              {activeTab === tab.id && (
                <span
                  className="absolute bottom-0 left-0 right-0 h-[2px]"
                  style={{ background: 'var(--teal-600)' }}
                />
              )}
            </button>
          ))}
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Terminal
                className="w-3.5 h-3.5"
                style={{ color: 'var(--teal-600)' }}
              />
              <span
                className="text-[12px] font-medium"
                style={{ color: 'var(--text-2)' }}
              >
                {tabs.find((t) => t.id === activeTab)?.label} Embed Code
              </span>
            </div>
            <button
              onClick={handleCopy}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors"
              style={{
                background: copied
                  ? 'rgba(16, 185, 129, 0.1)'
                  : 'var(--bg-raised)',
                color: copied ? '#10b981' : 'var(--text-2)',
              }}
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copied!
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy
                </>
              )}
            </button>
          </div>

          <pre
            className="rounded-xl p-4 overflow-x-auto text-[12px] leading-relaxed"
            style={{
              background: 'var(--bg-code)',
              color: 'var(--text-code)',
            }}
          >
            <code>{currentCode}</code>
          </pre>
        </div>
      </div>

      <div className="card-surface p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center"
              style={{ background: 'var(--teal-50)' }}
            >
              <Globe className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
            </div>
            <div>
              <p
                className="text-[13px] font-medium"
                style={{ color: 'var(--text-1)' }}
              >
                Preview your widget
              </p>
              <p className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                Test the chatbot widget in a live environment
              </p>
            </div>
          </div>
          <a
            href={previewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[12px] font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open Widget
          </a>
        </div>
      </div>
    </div>
  )
}
