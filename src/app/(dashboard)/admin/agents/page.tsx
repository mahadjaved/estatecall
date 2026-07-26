'use client'

import { useCallback, useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { BarChart3, Bot, BookOpen, Loader2, Settings2, Sparkles } from 'lucide-react'
import AgentsList from './agents-list'
import AiSetup from './ai-setup'
import AiPlayground from './ai-playground'
import AiKnowledge from './ai-knowledge'
import AiUsage from './ai-usage'
import type { AiProviderMeta, PublicAiConfig } from './ai-types'

type Tab = 'setup' | 'playground' | 'knowledge' | 'usage' | 'agents'

const TABS: Array<{ id: Tab; label: string; icon: typeof Bot }> = [
  { id: 'setup', label: 'Setup', icon: Settings2 },
  { id: 'playground', label: 'Playground', icon: Sparkles },
  { id: 'knowledge', label: 'Knowledge', icon: BookOpen },
  { id: 'usage', label: 'Usage', icon: BarChart3 },
  { id: 'agents', label: 'Saved prompts', icon: Bot },
]

export default function AgentsPage() {
  const [tab, setTab] = useState<Tab>('setup')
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
    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="animate-fade-in">
      <div style={{ marginBottom: '18px' }}>
        <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>
          AI Agent
        </h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>
          Configure the assistant that answers your customers, ground it in your own content, and watch what it costs.
        </p>
      </div>

      {/* Tabs */}
      <div
        style={{
          display: 'flex',
          gap: '2px',
          borderBottom: '1px solid var(--border)',
          marginBottom: '20px',
          overflowX: 'auto',
        }}
      >
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = tab === id
          return (
            <button
              key={id}
              onClick={() => setTab(id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '7px',
                padding: '10px 16px',
                border: 'none',
                background: 'transparent',
                borderBottom: `2px solid ${active ? 'var(--teal-600)' : 'transparent'}`,
                color: active ? 'var(--teal-600)' : 'var(--text-3)',
                fontSize: '13px',
                fontWeight: active ? 700 : 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                marginBottom: '-1px',
              }}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          )
        })}
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
          <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--teal-600)' }} />
        </div>
      ) : error && tab !== 'agents' ? (
        <div
          style={{
            padding: '16px',
            borderRadius: '12px',
            background: '#fffbeb',
            border: '1px solid #fde68a',
            color: '#92400e',
            fontSize: '13px',
            maxWidth: '620px',
            lineHeight: 1.6,
          }}
        >
          {error}
          {error.includes('business') && ' Create your business in Settings first.'}
        </div>
      ) : (
        <>
          {tab === 'setup' && config && <AiSetup config={config} providers={providers} onSaved={setConfig} />}
          {tab === 'playground' && config && <AiPlayground config={config} />}
          {tab === 'knowledge' && <AiKnowledge />}
          {tab === 'usage' && <AiUsage />}
          {tab === 'agents' && <AgentsList />}
        </>
      )}
    </motion.div>
  )
}
