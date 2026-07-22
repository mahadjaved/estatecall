'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import {
  MessageCircle,
  Search,
  Settings,
  Send,
  ArrowLeft,
  Phone,
  MoreVertical,
  Bot,
  BotOff,
  Archive,
  Check,
  CheckCheck,
  Loader2,
  Copy,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'

interface ContactWithMessage {
  id: string
  business_id: string
  phone_number: string
  name: string | null
  bot_status: 'active' | 'paused'
  created_at: string
  last_message: {
    content: string
    sender: string
    status: string
    timestamp: string
  } | null
}

interface Message {
  id: string
  contact_id: string
  business_id: string
  sender: 'user' | 'bot' | 'agent'
  content: string
  wa_message_id: string | null
  status: 'sent' | 'delivered' | 'read'
  timestamp: string
}

interface WhatsAppConfig {
  id: string
  business_id: string
  is_active: boolean
  auto_reply: boolean
  phone_number_id: string | null
  access_token: string | null
  webhook_url: string | null
  verify_token: string | null
}

function timeAgo(date: string) {
  const seconds = Math.floor((Date.now() - new Date(date).getTime()) / 1000)
  if (seconds < 60) return 'now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d`
  return format(new Date(date), 'M/d/yy')
}

function groupMessagesByDate(messages: Message[]): { date: string; messages: Message[] }[] {
  const groups: { date: string; messages: Message[] }[] = []
  let currentDate = ''
  for (const msg of messages) {
    const msgDate = format(new Date(msg.timestamp), 'MMMM d, yyyy')
    if (msgDate !== currentDate) {
      currentDate = msgDate
      groups.push({ date: msgDate, messages: [] })
    }
    groups[groups.length - 1].messages.push(msg)
  }
  return groups
}

function MessageStatus({ status }: { status: string }) {
  if (status === 'read') return <CheckCheck className="w-3.5 h-3.5" style={{ color: '#53bdeb' }} />
  if (status === 'delivered') return <CheckCheck className="w-3.5 h-3.5" style={{ color: '#8696a0' }} />
  if (status === 'sent') return <Check className="w-3.5 h-3.5" style={{ color: '#8696a0' }} />
  return <Check className="w-3.5 h-3.5" style={{ color: '#8696a0' }} />
}

export default function WhatsAppPage() {
  const [config, setConfig] = useState<WhatsAppConfig | null>(null)
  const [contacts, setContacts] = useState<ContactWithMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [activeContactId, setActiveContactId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [inputText, setInputText] = useState('')
  const [sending, setSending] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [showMenu, setShowMenu] = useState(false)
  const [copiedWebhook, setCopiedWebhook] = useState(false)
  const [businessId, setBusinessId] = useState<string | null>(null)
  const [phoneNumberIdInput, setPhoneNumberIdInput] = useState('')
  const [accessTokenInput, setAccessTokenInput] = useState('')
  const [savingCredentials, setSavingCredentials] = useState(false)
  const [credentialsSaved, setCredentialsSaved] = useState(false)
  const [configLoaded, setConfigLoaded] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const fetchConfig = useCallback(async () => {
    const supabase = createClient()
    if (!supabase) {
      setConfigLoaded(true)
      return
    }
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      setConfigLoaded(true)
      return
    }
    const { data: business } = await supabase
      .from('businesses')
      .select('id, slug')
      .eq('user_id', user.id)
      .limit(1)
      .single()
    if (!business) {
      setConfigLoaded(true)
      return
    }
    setBusinessId(business.id)
    const { data } = await supabase
      .from('whatsapp_config')
      .select('*')
      .eq('business_id', business.id)
      .limit(1)
      .single()

    if (data) {
      const cfg = data as WhatsAppConfig
      if (!cfg.webhook_url) {
        const webhookUrl = `${window.location.origin}/api/whatsapp/`
        await supabase.from('whatsapp_config').update({ webhook_url: webhookUrl }).eq('id', cfg.id)
        cfg.webhook_url = webhookUrl
      }
      setConfig(cfg)
    } else {
      const webhookUrl = `${window.location.origin}/api/whatsapp/`
      const verifyToken = process.env.NEXT_PUBLIC_WHATSAPP_VERIFY_TOKEN || 'estatecall_verify'
      const { data: newConfig } = await supabase
        .from('whatsapp_config')
        .insert({
          business_id: business.id,
          is_active: false,
          auto_reply: true,
          webhook_url: webhookUrl,
          verify_token: verifyToken,
        })
        .select('*')
        .single()
      if (newConfig) setConfig(newConfig as WhatsAppConfig)
    }
    setConfigLoaded(true)
  }, [])

  const fetchContacts = useCallback(async () => {
    if (!businessId) return
    try {
      const res = await fetch(`/api/contacts?business_id=${businessId}`)
      if (res.ok) {
        const data = await res.json()
        setContacts(data.contacts || [])
      }
    } catch (err) {
      console.error('Failed to fetch contacts:', err)
    }
  }, [businessId])

  useEffect(() => {
    fetchConfig()
  }, [fetchConfig])

  useEffect(() => {
    if (businessId) {
      setLoading(false)
      fetchContacts()
    }
  }, [businessId, fetchContacts])

  useEffect(() => {
    if (!businessId) return
    const supabase = createClient()
    if (!supabase) return

    const channel = supabase
      .channel('messages-realtime')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `business_id=eq.${businessId}`,
        },
        (payload: { new: Record<string, unknown> }) => {
          const newMsg = payload.new
          const msg: Message = {
            id: newMsg.id as string,
            contact_id: newMsg.contact_id as string,
            business_id: newMsg.business_id as string,
            sender: newMsg.sender as Message['sender'],
            content: newMsg.content as string,
            wa_message_id: (newMsg.wa_message_id as string) || null,
            status: newMsg.status as Message['status'],
            timestamp: newMsg.timestamp as string,
          }
          if (msg.contact_id === activeContactId) {
            setMessages((prev) => [...prev, msg])
          }
          setContacts((prev) =>
            prev.map((c) =>
              c.id === msg.contact_id
                ? {
                    ...c,
                    last_message: {
                      content: msg.content,
                      sender: msg.sender,
                      status: msg.status,
                      timestamp: msg.timestamp,
                    },
                  }
                : c
            ).sort((a, b) => {
              const aTime = a.last_message?.timestamp || a.created_at
              const bTime = b.last_message?.timestamp || b.created_at
              return new Date(bTime).getTime() - new Date(aTime).getTime()
            })
          )
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [businessId, activeContactId])

  const fetchMessages = useCallback(async (contactId: string) => {
    setMessagesLoading(true)
    try {
      const res = await fetch(`/api/contacts/${contactId}/messages`)
      if (res.ok) {
        const data = await res.json()
        setMessages(data.messages || [])
      }
    } catch (err) {
      console.error('Failed to fetch messages:', err)
    }
    setMessagesLoading(false)
  }, [])

  useEffect(() => {
    if (activeContactId) {
      fetchMessages(activeContactId)
    } else {
      setMessages([])
    }
  }, [activeContactId, fetchMessages])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowMenu(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const sendMessage = async () => {
    if (!activeContactId || inputText.trim() === '' || sending) return
    setSending(true)
    const content = inputText.trim()
    setInputText('')
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase!.auth.getUser()
      const optimisticMsg: Message = {
        id: `temp-${Date.now()}`,
        contact_id: activeContactId,
        business_id: businessId!,
        sender: 'agent',
        content,
        wa_message_id: null,
        status: 'sent',
        timestamp: new Date().toISOString(),
      }
      setMessages((prev) => [...prev, optimisticMsg])

      const res = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contactId: activeContactId, content }),
      })
      if (res.ok) {
        const data = await res.json()
        if (data.message) {
          setMessages((prev) =>
            prev.map((m) => (m.id === optimisticMsg.id ? data.message as Message : m))
          )
        }
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticMsg.id))
      }
    } catch {
      setMessages((prev) => prev.filter((m) => !m.id.startsWith('temp-')))
    }
    setSending(false)
    fetchContacts()
  }

  const toggleBotStatus = async (contactId: string, currentStatus: string) => {
    const newStatus = currentStatus === 'active' ? 'paused' : 'active'
    try {
      const res = await fetch(`/api/contacts/${contactId}/bot-status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bot_status: newStatus }),
      })
      if (res.ok) {
        setContacts((prev) =>
          prev.map((c) => (c.id === contactId ? { ...c, bot_status: newStatus as 'active' | 'paused' } : c))
        )
      }
    } catch (err) {
      console.error('Failed to update bot_status:', err)
    }
  }

  const updateConfig = async (updates: Partial<WhatsAppConfig>) => {
    if (!config) return false
    if (!config.webhook_url) {
      updates.webhook_url = `${window.location.origin}/api/whatsapp/`
    }
    try {
      const res = await fetch('/api/whatsapp/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ configId: config.id, updates }),
      })
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        console.error('Failed to update WhatsApp config:', errData.error || res.statusText)
        return false
      }
      const { config: updatedConfig } = await res.json()
      if (updatedConfig) {
        setConfig(updatedConfig as WhatsAppConfig)
      }
      return true
    } catch (err) {
      console.error('Failed to update WhatsApp config:', err)
      return false
    }
  }

  const saveCredentials = async () => {
    setSavingCredentials(true)
    setCredentialsSaved(false)
    const success = await updateConfig({
      phone_number_id: phoneNumberIdInput || null,
      access_token: accessTokenInput || null,
    })
    if (success) {
      setCredentialsSaved(true)
      setTimeout(() => setCredentialsSaved(false), 3000)
    }
    setSavingCredentials(false)
  }

  const copyWebhook = () => {
    if (config?.webhook_url) {
      navigator.clipboard.writeText(config.webhook_url)
      setCopiedWebhook(true)
      setTimeout(() => setCopiedWebhook(false), 2000)
    }
  }

  const filteredContacts = contacts.filter((c) => {
    if (!search) return true
    const q = search.toLowerCase()
    const name = (c.name || c.phone_number).toLowerCase()
    return name.includes(q) || c.phone_number.includes(q)
  })

  const activeContact = contacts.find((c) => c.id === activeContactId) ?? null
  const messageGroups = groupMessagesByDate(messages)

  if (loading || !configLoaded) {
    return (
      <div style={{ height: 'calc(100vh - 8rem)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: '#25D366' }} />
      </div>
    )
  }

  if (showSettings) {
    return (
      <div className="animate-fade-in" style={{ height: 'calc(100vh - 8rem)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
          <button
            onClick={() => setShowSettings(false)}
            style={{
              width: '36px', height: '36px', borderRadius: '8px',
              border: '1px solid var(--border)', background: 'var(--bg-surface)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer', flexShrink: 0,
            }}
          >
            <ArrowLeft className="w-4 h-4" style={{ color: 'var(--text-2)' }} />
          </button>
          <div>
            <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>WhatsApp Settings</h1>
            <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>Configure your WhatsApp integration</p>
          </div>
        </div>

        <div style={{ maxWidth: '640px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '12px', padding: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <div>
                <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>Connection Status</div>
                <div className="text-[12px]" style={{ color: 'var(--text-3)' }}>Enable or disable WhatsApp messaging</div>
              </div>
              <button
                onClick={async () => {
                  const newActive = !config?.is_active
                  const success = await updateConfig({ is_active: newActive })
                  if (!success) {
                    console.error('Failed to toggle WhatsApp connection')
                  }
                }}
                style={{
                  width: '44px', height: '24px', borderRadius: '12px', border: 'none',
                  background: config?.is_active ? '#25D366' : '#d1d5db',
                  cursor: 'pointer', position: 'relative', transition: 'background 0.2s',
                }}
              >
                <div style={{
                  width: '20px', height: '20px', borderRadius: '50%', background: 'white',
                  position: 'absolute', top: '2px',
                  left: config?.is_active ? '22px' : '2px',
                  transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                }} />
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: config?.is_active ? '#25D366' : '#ef4444' }} />
              <span className="text-[12px]" style={{ color: 'var(--text-3)' }}>
                {config?.is_active ? 'Connected and active' : 'Disconnected'}
              </span>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '12px', padding: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <div>
                <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>Auto-Reply</div>
                <div className="text-[12px]" style={{ color: 'var(--text-3)' }}>Automatically respond to incoming messages with AI</div>
              </div>
              <button
                onClick={async () => {
                  const newAutoReply = !config?.auto_reply
                  const success = await updateConfig({ auto_reply: newAutoReply })
                  if (!success) {
                    console.error('Failed to toggle auto-reply')
                  }
                }}
                style={{
                  width: '44px', height: '24px', borderRadius: '12px', border: 'none',
                  background: config?.auto_reply ? '#25D366' : '#d1d5db',
                  cursor: 'pointer', position: 'relative', transition: 'background 0.2s',
                }}
              >
                <div style={{
                  width: '20px', height: '20px', borderRadius: '50%', background: 'white',
                  position: 'absolute', top: '2px',
                  left: config?.auto_reply ? '22px' : '2px',
                  transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                }} />
              </button>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '12px', padding: '20px' }}>
            <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)', marginBottom: '12px' }}>Webhook URL</div>
            <div className="text-[12px]" style={{ color: 'var(--text-3)', marginBottom: '12px' }}>
              Configure this URL in your Meta Developer Console under WhatsApp &gt; Configuration &gt; Webhook
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <div style={{
                flex: 1, padding: '10px 12px', borderRadius: '8px',
                background: 'var(--bg-raised)', border: '1px solid var(--border)',
                fontSize: '12px', fontFamily: 'monospace', color: 'var(--text-2)',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>
                {config?.webhook_url || 'Not configured'}
              </div>
              <button
                onClick={copyWebhook}
                disabled={!config?.webhook_url}
                style={{
                  padding: '10px 12px', borderRadius: '8px',
                  border: '1px solid var(--border)',
                  background: copiedWebhook ? '#dcfce7' : 'var(--bg-raised)',
                  cursor: config?.webhook_url ? 'pointer' : 'not-allowed',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
              >
                {copiedWebhook ? (
                  <Check className="w-4 h-4" style={{ color: '#16a34a' }} />
                ) : (
                  <Copy className="w-4 h-4" style={{ color: 'var(--text-3)' }} />
                )}
              </button>
            </div>
          </div>

          <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '12px', padding: '20px' }}>
            <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)', marginBottom: '12px' }}>API Credentials</div>
            <div className="text-[12px]" style={{ color: 'var(--text-3)', marginBottom: '16px' }}>
              Enter your Meta WhatsApp Business API credentials from the Meta Developer Console.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label className="text-[12px] font-medium" style={{ color: 'var(--text-2)', display: 'block', marginBottom: '4px' }}>
                  Phone Number ID
                </label>
                <input
                  type="text"
                  placeholder="e.g. 1234567890"
                  value={phoneNumberIdInput}
                  onChange={(e) => setPhoneNumberIdInput(e.target.value)}
                  style={{
                    width: '100%', padding: '10px 12px', borderRadius: '8px',
                    border: '1px solid var(--border)', background: 'var(--bg-raised)',
                    fontSize: '13px', color: 'var(--text-1)', outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
              <div>
                <label className="text-[12px] font-medium" style={{ color: 'var(--text-2)', display: 'block', marginBottom: '4px' }}>
                  Access Token
                </label>
                <input
                  type="password"
                  placeholder="Enter your permanent access token"
                  value={accessTokenInput}
                  onChange={(e) => setAccessTokenInput(e.target.value)}
                  style={{
                    width: '100%', padding: '10px 12px', borderRadius: '8px',
                    border: '1px solid var(--border)', background: 'var(--bg-raised)',
                    fontSize: '13px', color: 'var(--text-1)', outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
              <button
                onClick={saveCredentials}
                disabled={savingCredentials}
                style={{
                  padding: '10px 20px', borderRadius: '8px', border: 'none',
                  background: credentialsSaved ? '#16a34a' : '#25D366',
                  color: 'white', fontSize: '13px', fontWeight: 600,
                  cursor: savingCredentials ? 'not-allowed' : 'pointer',
                  opacity: savingCredentials ? 0.7 : 1,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                  transition: 'background 0.2s',
                }}
              >
                {savingCredentials ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : credentialsSaved ? (
                  <Check className="w-4 h-4" />
                ) : null}
                {savingCredentials ? 'Saving...' : credentialsSaved ? 'Saved!' : 'Save Credentials'}
              </button>
            </div>
          </div>

          {!config?.phone_number_id && !config?.access_token && (
            <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '12px', padding: '16px' }}>
              <div className="text-[13px] font-semibold" style={{ color: '#92400e', marginBottom: '8px' }}>Setup Instructions</div>
              <ol className="text-[12px]" style={{ color: '#78350f', paddingLeft: '16px', margin: 0, lineHeight: '1.8' }}>
                <li>Go to <a href="https://developers.facebook.com/" target="_blank" rel="noopener noreferrer" style={{ color: '#2563eb' }}>Meta Developers Console</a></li>
                <li>Create a new app or use an existing one with WhatsApp Business API product</li>
                <li>Navigate to WhatsApp &gt; Getting Started to find your Phone Number ID</li>
                <li>Generate a Permanent Access Token from System Users or use a temporary token for testing</li>
                <li>Set up the webhook URL above in WhatsApp &gt; Configuration</li>
                <li>Subscribe to messages and message_deliveries webhook fields</li>
              </ol>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="animate-fade-in" style={{ height: 'calc(100vh - 8rem)', display: 'flex', flexDirection: 'column' }}>
      <div style={{ flex: 1, display: 'flex', gap: 0, minHeight: 0, borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border)' }}>
        {/* Left Panel - Contacts */}
        <div
          style={{
            width: '340px', minWidth: '300px', display: 'flex', flexDirection: 'column',
            background: 'white', borderRight: '1px solid #e9edef',
          }}
        >
          <div
            style={{
              padding: '10px 16px', background: '#f0f2f5', display: 'flex',
              alignItems: 'center', justifyContent: 'space-between',
              borderBottom: '1px solid #e9edef', minHeight: '59px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <MessageCircle className="w-5 h-5" style={{ color: '#54656f' }} />
              <span className="text-[16px] font-bold" style={{ color: '#111b21' }}>WhatsApp</span>
              <div style={{ width: '10px', height: '10px', borderRadius: '50%', background: config?.is_active ? '#25D366' : '#ef4444', flexShrink: 0 }} />
            </div>
            <button
              onClick={() => setShowSettings(true)}
              style={{
                width: '32px', height: '32px', borderRadius: '50%', border: 'none',
                background: 'transparent', cursor: 'pointer', display: 'flex',
                alignItems: 'center', justifyContent: 'center', transition: 'background 0.15s',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = '#e4e6e8')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            >
              <Settings className="w-5 h-5" style={{ color: '#54656f' }} />
            </button>
          </div>

          <div style={{ padding: '8px 12px', background: 'white', borderBottom: '1px solid #e9edef' }}>
            <div style={{
              display: 'flex', alignItems: 'center', gap: '8px',
              padding: '0 12px', height: '35px', borderRadius: '8px', background: '#f0f2f5',
            }}>
              <Search className="w-15 h-15" style={{ color: '#54656f', width: '15px', height: '15px' }} />
              <input
                type="text"
                placeholder="Search or start new chat"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{
                  flex: 1, border: 'none', outline: 'none', background: 'transparent',
                  fontSize: '13px', color: '#111b21', lineHeight: '20px',
                }}
              />
            </div>
          </div>

          <div style={{ flex: 1, overflowY: 'auto' }}>
            {filteredContacts.length === 0 ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: '8px', padding: '40px 16px' }}>
                <MessageCircle className="w-10 h-10" style={{ color: '#d1d7db' }} />
                <p className="text-[13px]" style={{ color: '#667781', textAlign: 'center' }}>
                  {search ? 'No conversations found' : 'No conversations yet'}
                </p>
                {!search && (
                  <p className="text-[12px]" style={{ color: '#8696a0', textAlign: 'center' }}>
                    Messages from WhatsApp will appear here
                  </p>
                )}
              </div>
            ) : (
              filteredContacts.map((contact) => {
                const isSelected = contact.id === activeContactId
                const displayName = contact.name || contact.phone_number
                const initial = (contact.name || contact.phone_number || '?').charAt(0).toUpperCase()
                const lastMsgSnippet = contact.last_message?.content || 'No messages yet'
                const lastMsgTime = contact.last_message?.timestamp || contact.created_at
                return (
                  <div
                    key={contact.id}
                    onClick={() => setActiveContactId(contact.id)}
                    style={{
                      display: 'flex', alignItems: 'center', padding: '10px 16px', gap: '14px',
                      cursor: 'pointer', background: isSelected ? '#f0f2f5' : 'white',
                      borderBottom: '1px solid #f0f2f5', transition: 'background 0.1s',
                    }}
                    onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.background = '#f5f6f6' }}
                    onMouseLeave={(e) => { if (!isSelected) e.currentTarget.style.background = 'white' }}
                  >
                    <div style={{
                      width: '49px', height: '49px', borderRadius: '50%',
                      background: `hsl(${(contact.phone_number.charCodeAt(0) * 37) % 360}, 50%, 65%)`,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: '17px', fontWeight: 400, color: 'white', flexShrink: 0,
                    }}>
                      {initial}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                        <span style={{
                          fontSize: '16px', color: '#111b21', fontWeight: isSelected ? 600 : 400,
                          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        }}>
                          {displayName}
                        </span>
                        <span style={{ fontSize: '12px', color: '#667781', whiteSpace: 'nowrap', flexShrink: 0 }}>
                          {timeAgo(lastMsgTime)}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
                        {contact.last_message && (
                          <span style={{
                            fontSize: '12px', color: contact.last_message.sender === 'user' ? '#667781' : '#25D366',
                            fontWeight: 500, flexShrink: 0,
                          }}>
                            {contact.last_message.sender === 'user' ? '' : contact.last_message.sender === 'bot' ? 'AI: ' : 'You: '}
                          </span>
                        )}
                        <span style={{
                          fontSize: '13px', color: '#667781',
                          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1,
                        }}>
                          {contact.last_message ? lastMsgSnippet : contact.phone_number}
                        </span>
                        {contact.bot_status === 'paused' && (
                          <span style={{
                            fontSize: '10px', padding: '1px 6px', borderRadius: '4px',
                            background: '#fef3c7', color: '#92400e', fontWeight: 600, flexShrink: 0,
                          }}>
                            Paused
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>

        {/* Right Panel - Chat */}
        <div style={{
          flex: 1, display: 'flex', flexDirection: 'column',
          background: '#e5ddd5', backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='60'%3E%3Cg fill-rule='evenodd'%3E%3Cg fill='%23d9cfc1' fill-opacity='0.15'%3E%3Cpath d='m36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm-15 21v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4z'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")`,
          minWidth: 0,
        }}>
          {!activeContact ? (
            <div style={{
              flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
              flexDirection: 'column', gap: '16px', background: '#f0f2f5',
              borderBottom: '6px solid #25D366',
            }}>
              <div style={{
                width: '80px', height: '80px', borderRadius: '50%',
                background: '#dfe5e7', display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <MessageCircle className="w-10 h-10" style={{ color: '#cfd4d6' }} />
              </div>
              <div style={{ textAlign: 'center' }}>
                <p className="text-[28px] font-light" style={{ color: '#41525d', marginBottom: '8px' }}>WhatsApp Web</p>
                <p className="text-[13px]" style={{ color: '#667781', maxWidth: '450px', lineHeight: '1.6' }}>
                  Send and receive messages from your WhatsApp Business account.
                  Select a conversation to start chatting.
                </p>
              </div>
            </div>
          ) : (
            <>
              <div style={{
                padding: '10px 16px', background: '#f0f2f5', display: 'flex',
                alignItems: 'center', justifyContent: 'space-between',
                borderBottom: '1px solid #e9edef', minHeight: '59px',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                  <button
                    onClick={() => setActiveContactId(null)}
                    style={{
                      display: 'none', width: '32px', height: '32px', borderRadius: '50%',
                      border: 'none', background: 'transparent', cursor: 'pointer',
                      alignItems: 'center', justifyContent: 'center',
                    }}
                    className="md-hidden"
                  >
                    <ArrowLeft className="w-5 h-5" style={{ color: '#54656f' }} />
                  </button>
                  <div style={{
                    width: '40px', height: '40px', borderRadius: '50%', display: 'flex',
                    alignItems: 'center', justifyContent: 'center', fontSize: '16px',
                    fontWeight: 400, color: 'white', flexShrink: 0,
                    background: `hsl(${(activeContact.phone_number.charCodeAt(0) * 37) % 360}, 50%, 65%)`,
                  }}>
                    {(activeContact.name || activeContact.phone_number || '?').charAt(0).toUpperCase()}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{
                      fontSize: '16px', color: '#111b21', fontWeight: 400,
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}>
                      {activeContact.name || activeContact.phone_number}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '1px' }}>
                      <Phone className="w-3 h-3" style={{ color: '#667781' }} />
                      <span style={{ fontSize: '12px', color: '#667781' }}>{activeContact.phone_number}</span>
                      {activeContact.bot_status === 'paused' && (
                        <span style={{
                          fontSize: '10px', padding: '1px 6px', borderRadius: '4px',
                          background: '#fef3c7', color: '#92400e', fontWeight: 600, marginLeft: '4px',
                        }}>
                          Bot Paused
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginRight: '8px' }}>
                    <span className="text-[11px]" style={{ color: '#667781', whiteSpace: 'nowrap' }}>
                      {activeContact.bot_status === 'active' ? 'AI Bot' : 'Manual'}
                    </span>
                    <button
                      onClick={() => toggleBotStatus(activeContact.id, activeContact.bot_status)}
                      title={activeContact.bot_status === 'active' ? 'Pause AI Bot' : 'Resume AI Bot'}
                      style={{
                        width: '38px', height: '20px', borderRadius: '10px', border: 'none',
                        background: activeContact.bot_status === 'active' ? '#25D366' : '#d1d5db',
                        cursor: 'pointer', position: 'relative', transition: 'background 0.2s',
                      }}
                    >
                      <div style={{
                        width: '16px', height: '16px', borderRadius: '50%', background: 'white',
                        position: 'absolute', top: '2px',
                        left: activeContact.bot_status === 'active' ? '20px' : '2px',
                        transition: 'left 0.2s', display: 'flex', alignItems: 'center',
                        justifyContent: 'center', boxShadow: '0 1px 2px rgba(0,0,0,0.2)',
                      }}>
                        {activeContact.bot_status === 'active' ? (
                          <Bot className="w-3 h-3" style={{ color: '#25D366' }} />
                        ) : (
                          <BotOff className="w-3 h-3" style={{ color: '#9ca3af' }} />
                        )}
                      </div>
                    </button>
                  </div>
                  <div ref={menuRef} style={{ position: 'relative' }}>
                    <button
                      onClick={() => setShowMenu(!showMenu)}
                      style={{
                        width: '32px', height: '32px', borderRadius: '50%', border: 'none',
                        background: 'transparent', cursor: 'pointer', display: 'flex',
                        alignItems: 'center', justifyContent: 'center', transition: 'background 0.15s',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = '#e4e6e8')}
                      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                    >
                      <MoreVertical className="w-5 h-5" style={{ color: '#54656f' }} />
                    </button>
                    {showMenu && (
                      <div style={{
                        position: 'absolute', top: '100%', right: 0, marginTop: '4px',
                        background: 'white', borderRadius: '8px', boxShadow: '0 2px 12px rgba(0,0,0,0.15)',
                        border: '1px solid #e9edef', minWidth: '180px', zIndex: 100, padding: '4px 0',
                      }}>
                        <button
                          onClick={() => { setShowMenu(false); setActiveContactId(null) }}
                          style={{
                            width: '100%', display: 'flex', alignItems: 'center', gap: '10px',
                            padding: '10px 16px', border: 'none', background: 'transparent',
                            cursor: 'pointer', fontSize: '14px', color: '#3b4a54', textAlign: 'left',
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = '#f5f6f6')}
                          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                        >
                          <Archive className="w-4 h-4" style={{ color: '#8696a0' }} />
                          Close Chat
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div style={{
                flex: 1, overflowY: 'auto', padding: '20px 60px',
                display: 'flex', flexDirection: 'column', gap: '2px', minHeight: 0,
              }}>
                {messagesLoading ? (
                  <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Loader2 className="w-6 h-6 animate-spin" style={{ color: '#8696a0' }} />
                  </div>
                ) : messages.length === 0 ? (
                  <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <div style={{ padding: '12px 16px', background: '#fdf4c5', borderRadius: '8px', boxShadow: '0 1px 0.5px rgba(11,20,26,0.13)' }}>
                      <p className="text-[12px]" style={{ color: '#54656f', textAlign: 'center' }}>
                        Messages are end-to-end encrypted. Send a message to start the conversation.
                      </p>
                    </div>
                  </div>
                ) : (
                  messageGroups.map((group) => (
                    <div key={group.date}>
                      <div style={{ display: 'flex', justifyContent: 'center', margin: '12px 0' }}>
                        <div style={{ padding: '6px 12px', background: '#e2dfd0', borderRadius: '8px', boxShadow: '0 1px 0.5px rgba(11,20,26,0.13)' }}>
                          <span style={{ fontSize: '12px', color: '#54656f', fontWeight: 500 }}>{group.date}</span>
                        </div>
                      </div>
                      {group.messages.map((msg) => {
                        const isOutgoing = msg.sender === 'bot' || msg.sender === 'agent'
                        return (
                          <div key={msg.id} style={{ display: 'flex', justifyContent: isOutgoing ? 'flex-end' : 'flex-start', marginBottom: '2px' }}>
                            <div style={{ maxWidth: '65%', position: 'relative' }}>
                              <div style={{
                                padding: '6px 7px 8px 9px', borderRadius: '8px',
                                background: isOutgoing ? '#d9fdd3' : 'white',
                                boxShadow: '0 1px 0.5px rgba(11,20,26,0.13)',
                                borderTopRightRadius: isOutgoing ? '0' : '8px',
                                borderTopLeftRadius: isOutgoing ? '8px' : '0',
                              }}>
                                {!isOutgoing && (
                                  <svg viewBox="0 0 8 13" style={{ position: 'absolute', top: '0', left: '-8px', width: '8px', height: '13px' }}>
                                    <path d="M5.188 0H0v13a.6.6 0 0 0 .6.6H5.188a.6.6 0 0 0 .6-.6V.6a.6.6 0 0 0-.6-.6z" fill="white" />
                                  </svg>
                                )}
                                {isOutgoing && (
                                  <svg viewBox="0 0 8 13" style={{ position: 'absolute', top: '0', right: '-8px', width: '8px', height: '13px' }}>
                                    <path d="M2.812 0H8v13a.6.6 0 0 1-.6.6H2.812a.6.6 0 0 1-.6-.6V.6c0-.331.269-.6.6-.6z" fill="#d9fdd3" />
                                  </svg>
                                )}
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                  {msg.sender === 'bot' && (
                                    <span style={{ fontSize: '11px', color: '#25D366', fontWeight: 600 }}>AI Assistant</span>
                                  )}
                                  {msg.sender === 'agent' && (
                                    <span style={{ fontSize: '11px', color: '#00a884', fontWeight: 600 }}>You</span>
                                  )}
                                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: '6px' }}>
                                    <span style={{
                                      fontSize: '14.2px', color: '#111b21', lineHeight: '19px',
                                      wordBreak: 'break-word', whiteSpace: 'pre-wrap',
                                    }}>
                                      {msg.content}
                                    </span>
                                    <span style={{ display: 'flex', alignItems: 'center', gap: '3px', flexShrink: 0, marginLeft: '4px', paddingBottom: '1px' }}>
                                      <span style={{ fontSize: '11px', color: '#667781', whiteSpace: 'nowrap' }}>
                                        {format(new Date(msg.timestamp), 'h:mm a')}
                                      </span>
                                      {isOutgoing && <MessageStatus status={msg.status} />}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>

              <div style={{ padding: '10px 16px', background: '#f0f2f5', display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', background: 'white', borderRadius: '8px', padding: '0 12px', height: '42px' }}>
                  <input
                    ref={inputRef}
                    type="text"
                    placeholder="Type a message"
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault()
                        sendMessage()
                      }
                    }}
                    style={{
                      flex: 1, border: 'none', outline: 'none', background: 'transparent',
                      fontSize: '15px', color: '#111b21', lineHeight: '20px',
                    }}
                  />
                </div>
                <button
                  onClick={sendMessage}
                  disabled={inputText.trim() === '' || sending}
                  style={{
                    width: '42px', height: '42px', borderRadius: '50%', border: 'none',
                    background: inputText.trim() !== '' && !sending ? '#00a884' : '#d1d7db',
                    cursor: inputText.trim() !== '' && !sending ? 'pointer' : 'default',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                    transition: 'background 0.15s',
                  }}
                >
                  {sending ? (
                    <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'white' }} />
                  ) : (
                    <Send className="w-5 h-5" style={{ color: inputText.trim() !== '' ? 'white' : '#8696a0', marginLeft: '2px' }} />
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <style jsx global>{`
        @media (max-width: 768px) {
          .md-hidden {
            display: flex !important;
          }
        }
      `}</style>
    </div>
  )
}
