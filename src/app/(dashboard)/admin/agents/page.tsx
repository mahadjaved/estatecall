'use client'

import { useCallback, useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { BarChart3, Bot, BookOpen, Globe2, Loader2, Settings2, Sparkles, Phone } from 'lucide-react'
import AiSetup from './ai-setup'
import type { AiProviderMeta, PublicAiConfig } from './ai-types'
import { cn } from '@/lib/utils'
import { useDeepLinkTab } from '@/hooks/use-deep-link-action'
import { useModuleAccess } from '@/hooks/use-business-access'

import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { Info } from 'lucide-react'

function TabLoading() {
  return <p role="status" className="py-12 text-center text-sm text-muted-foreground">Loading tab…</p>
}

const AgentsList = dynamic(() => import('./agents-list'), { loading: TabLoading })
const AiCalling = dynamic(() => import('./ai-calling'), { loading: TabLoading })
const AiPlayground = dynamic(() => import('./ai-playground'), { loading: TabLoading })
const AiKnowledge = dynamic(() => import('./ai-knowledge'), { loading: TabLoading })
const WebsiteKnowledgeImport = dynamic(() => import('./website-knowledge-import'), { loading: TabLoading })
const AiUsage = dynamic(() => import('./ai-usage'), { loading: TabLoading })

type Tab = 'calling' | 'setup' | 'playground' | 'knowledge' | 'website-import' | 'usage' | 'agents'

const TABS: Array<{ id: Tab; label: string; icon: typeof Bot }> = [
  { id: 'setup', label: 'Setup', icon: Settings2 },
  { id: 'calling', label: 'Voice', icon: Phone },
  { id: 'playground', label: 'Playground', icon: Sparkles },
  { id: 'knowledge', label: 'Knowledge', icon: BookOpen },
  { id: 'website-import', label: 'Website Import', icon: Globe2 },
  { id: 'usage', label: 'Usage', icon: BarChart3 },
  { id: 'agents', label: 'Saved Agents', icon: Bot },
]

const TAB_IDS = TABS.map((t) => t.id) as readonly Tab[]

export default function AgentsPage() {
  const { canEdit } = useModuleAccess('ai_agent')
  const [tab, setTab] = useState<Tab>('setup')

  // Global search can land on a specific sub-page, e.g. AI Agent → Knowledge.
  useDeepLinkTab<Tab>(TAB_IDS, setTab)
  const [config, setConfig] = useState<PublicAiConfig | null>(null)
  const [providers, setProviders] = useState<Record<string, AiProviderMeta>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/config')
      if (res.ok) {
        const data = await res.json()
        setConfig(data.config as PublicAiConfig)
        setProviders(data.providers || {})
        setError(null)
      } else {
        const data = await res.json().catch(() => ({}))
        setError(
          res.status === 401
            ? 'Sign in to configure the AI assistant.'
            : data.error || 'Could not load the AI configuration.'
        )
      }
    } catch {
      setError('Could not reach the server.')
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight">AI Agent</h1>
        <p className="text-muted-foreground">Configure, train, and monitor your AI calling agents.</p>
      </div>

      {/* Segmented control — same pattern as Flows Canvas/List */}
      <div className="flex items-center justify-between">
        <div className="inline-flex rounded-lg border p-0.5 overflow-x-auto no-scrollbar max-w-full">
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = tab === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap',
                  active
                    ? 'bg-muted text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            )
          })}
        </div>

        <HoverCard>
          <HoverCardTrigger asChild>
            <button className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors hover:bg-muted/50">
              <Info className="h-3.5 w-3.5" />
              Help
            </button>
          </HoverCardTrigger>
          <HoverCardContent align="end" className="w-80">
            <div className="flex gap-4">
              <Sparkles className="w-5 h-5 text-primary shrink-0" />
              <div className="text-sm text-muted-foreground leading-relaxed">
                The assistant uses your <strong className="text-foreground">Listings</strong>, <strong className="text-foreground">System Directives</strong>, and <strong className="text-foreground">Knowledge Base</strong> to interact with customers. It automatically transitions to human agents when it detects complex queries or reaches the handoff threshold.
              </div>
            </div>
          </HoverCardContent>
        </HoverCard>
      </div>

      <div className="mt-6">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 gap-4">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
            <p className="text-sm text-muted-foreground">Loading AI configuration...</p>
          </div>
        ) : error && tab !== 'agents' ? (
          <div className="p-4 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-sm max-w-2xl">
            {error}
            {error.includes('business') && ' Please create your business in Settings first.'}
          </div>
        ) : (
          <fieldset disabled={!canEdit} className="contents">
          <div key={tab} className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-100">
            {tab === 'setup' && config && <AiSetup config={config} providers={providers} onSaved={setConfig} />}
            {tab === 'calling' && <AiCalling />}
            {tab === 'playground' && config && <AiPlayground config={config} />}
            {tab === 'knowledge' && <AiKnowledge />}
            {tab === 'website-import' && <WebsiteKnowledgeImport />}
            {tab === 'usage' && <AiUsage />}
            {tab === 'agents' && <AgentsList />}
          </div>
          </fieldset>
        )}
      </div>
    </div>
  )
}

