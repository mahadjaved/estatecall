'use client'

import { useState, useEffect, useCallback } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Plus,
  Bot,
  MoreHorizontal,
  Pencil,
  Trash2,
  X,
  Loader2,
  Power,
  PowerOff,
  BookOpen,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'

const agentSchema = z.object({
  name: z.string().min(1, 'Agent name is required'),
  description: z.string().optional(),
  system_prompt: z.string().optional(),
})

type AgentForm = z.infer<typeof agentSchema>

interface KnowledgeDoc {
  id: string
  title: string
  agent_id: string | null
}

interface Agent {
  id: string
  name: string
  description: string | null
  is_active: boolean
  created_at: string
  system_prompt: string | null
  knowledge_documents?: { id: string; title: string }[]
}

export default function AgentsList() {
  const [agents, setAgents] = useState<Agent[]>([])
  const [allDocs, setAllDocs] = useState<KnowledgeDoc[]>([])
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingAgent, setEditingAgent] = useState<Agent | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionMenuId, setActionMenuId] = useState<string | null>(null)
  const [showAddDocForAgent, setShowAddDocForAgent] = useState(false)
  const [newDocTitle, setNewDocTitle] = useState('')
  const [newDocContent, setNewDocContent] = useState('')
  const [addingDoc, setAddingDoc] = useState(false)

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<AgentForm>({
    resolver: zodResolver(agentSchema),
  })

  const fetchAgents = useCallback(async () => {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const { data: business } = await supabase
      .from('businesses')
      .select('id')
      .eq('user_id', user.id)
      .single()

    if (!business) {
      setLoading(false)
      return
    }

    const { data } = await supabase
      .from('agents')
      .select('*, knowledge_documents:ai_knowledge_documents(id, title)')
      .eq('business_id', business.id)
      .order('created_at', { ascending: false })

    setAgents((data ?? []) as Agent[])

    const { data: docs } = await supabase
      .from('ai_knowledge_documents')
      .select('id, title, agent_id')
      .eq('business_id', business.id)
      .order('title')
    setAllDocs((docs ?? []) as KnowledgeDoc[])

    setLoading(false)
  }, [])

  useEffect(() => {
    fetchAgents()
  }, [fetchAgents])

  const openCreate = () => {
    setEditingAgent(null)
    reset({ name: '', description: '', system_prompt: '' })
    setSelectedDocIds([])
    setShowAddDocForAgent(false)
    setNewDocTitle('')
    setNewDocContent('')
    setDialogOpen(true)
  }

  const openEdit = (agent: Agent) => {
    setEditingAgent(agent)
    reset({
      name: agent.name,
      description: agent.description ?? '',
      system_prompt: agent.system_prompt ?? '',
    })
    setSelectedDocIds(agent.knowledge_documents?.map((doc) => doc.id) ?? [])
    setShowAddDocForAgent(false)
    setNewDocTitle('')
    setNewDocContent('')
    setDialogOpen(true)
    setActionMenuId(null)
  }

  const toggleDoc = (docId: string) => {
    setSelectedDocIds((prev) => (prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]))
  }

  const onSubmit = async (data: AgentForm) => {
    setSubmitting(true)
    setError(null)
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { setError('Not authenticated'); setSubmitting(false); return }

      const { data: business } = await supabase
        .from('businesses')
        .select('id')
        .eq('user_id', user.id)
        .single()

      if (!business) { setError('No business found. Complete setup first.'); setSubmitting(false); return }

      let agentId: string | null = null
      let result
      if (editingAgent) {
        result = await supabase
          .from('agents')
          .update({
            name: data.name,
            description: data.description || null,
            system_prompt: data.system_prompt || null,
          })
          .eq('id', editingAgent.id)
          .select('id')
          .single()
        agentId = editingAgent.id
      } else {
        result = await supabase.from('agents').insert({
          business_id: business.id,
          name: data.name,
          description: data.description || null,
          system_prompt: data.system_prompt || null,
        }).select('id').single()
      }

      if (result.error) {
        setError(result.error.message)
        setSubmitting(false)
        return
      }
      agentId = agentId || ((result.data as { id: string } | null)?.id ?? null)

      // Sync knowledge document assignments for this agent.
      if (agentId) {
        // First, unassign any docs currently assigned to this agent that are no longer selected.
        const { data: currentDocs } = await supabase
          .from('ai_knowledge_documents')
          .select('id')
          .eq('agent_id', agentId)
        const currentIds = ((currentDocs || []) as { id: string }[]).map((d) => d.id)
        const toRemove = currentIds.filter((id) => !selectedDocIds.includes(id))
        const toAdd = selectedDocIds.filter((id) => !currentIds.includes(id))
        // Safety: ensure documents belong to this business.
        if (toRemove.length) {
          await supabase
            .from('ai_knowledge_documents')
            .update({ agent_id: null })
            .in('id', toRemove)
            .eq('business_id', business.id)
        }
        if (toAdd.length) {
          await supabase
            .from('ai_knowledge_documents')
            .update({ agent_id: agentId })
            .in('id', toAdd)
            .eq('business_id', business.id)
        }
        // Backfill chunk.agent_id to mirror document.agent_id so retrieval works immediately.
        if (toAdd.length || toRemove.length) {
          const fallback = async () => {
            if (toRemove.length) {
              await (
                supabase
                  .from('ai_knowledge_chunks')
                  .update({ agent_id: null })
                  .in('document_id', toRemove) as unknown as Promise<{ error?: { message: string } | null }>
              )
            }
            if (toAdd.length && agentId) {
              await (
                supabase
                  .from('ai_knowledge_chunks')
                  .update({ agent_id: agentId })
                  .in('document_id', toAdd) as unknown as Promise<{ error?: { message: string } | null }>
              )
            }
          }
          try {
            // Prefer the server-side helper (new in this migration); fall back to a manual sync if it's missing.
            const res = await supabase.rpc('sync_agent_knowledge_chunks' as never) as unknown as { error?: { message: string } | null }
            if (res?.error) await fallback()
          } catch {
            await fallback()
          }
        }
      }

      setDialogOpen(false)
      reset()
      setSelectedDocIds([])
      fetchAgents()
      addToast({ title: editingAgent ? 'Agent updated' : 'Agent created', type: 'success', variant: 'full' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    }
    setSubmitting(false)
  }

  const toggleActive = async (agent: Agent) => {
    const supabase = createClient()
    await supabase
      .from('agents')
      .update({ is_active: !agent.is_active })
      .eq('id', agent.id)
    fetchAgents()
    addToast({ title: agent.is_active ? 'Agent deactivated' : 'Agent activated', type: 'success', variant: 'compact' })
    setActionMenuId(null)
  }

  const deleteAgent = async (agentId: string) => {
    const supabase = createClient()
    await supabase.from('agents').delete().eq('id', agentId)
    fetchAgents()
    addToast({ title: 'Agent deleted', type: 'success', variant: 'compact' })
    setActionMenuId(null)
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>Saved Agents</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>
            Create AI agent personas, assign custom knowledge, and pick one for your website or WhatsApp.
          </p>
        </div>
        <button onClick={openCreate} className="btn-primary">
          <Plus className="w-4 h-4" />
          Create Agent
        </button>
      </div>

      <div className="card-surface">
        <table className="w-full">
          <thead>
            <tr className="border-b" style={{ borderColor: 'hsl(var(--divider))' }}>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Agent</th>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Knowledge</th>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Status</th>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Created</th>
              <th className="text-right px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <tr key={i} className="border-b last:border-0" style={{ borderColor: 'hsl(var(--divider))' }}>
                  <td className="px-5 py-3"><div className="w-32 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-24 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-16 h-5 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-24 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-8 h-4 rounded shimmer-bg ml-auto" /></td>
                </tr>
              ))
            ) : agents.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-12 text-center">
                  <Bot className="w-10 h-10 mx-auto mb-3" style={{ color: 'var(--text-4)' }} />
                  <p className="text-[13px] font-medium" style={{ color: 'var(--text-3)' }}>No agents yet</p>
                  <p className="text-[12px] mt-1" style={{ color: 'var(--text-4)' }}>Create your first saved AI agent</p>
                </td>
              </tr>
            ) : (
              agents.map((agent) => (
                <tr key={agent.id} className="border-b last:border-0 hover:bg-[var(--bg-raised)] transition-colors" style={{ borderColor: 'hsl(var(--divider))' }}>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: 'var(--teal-50)' }}>
                        <Bot className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
                      </div>
                      <div>
                        <span className="text-[13px] font-medium block" style={{ color: 'var(--text-1)' }}>{agent.name}</span>
                        {agent.description && (
                          <span className="text-[11px]" style={{ color: 'var(--text-3)' }}>{agent.description}</span>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    {(agent.knowledge_documents?.length ?? 0) > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {agent.knowledge_documents!.slice(0, 3).map((d) => (
                          <span key={d.id} className="inline-flex items-center gap-1 text-[10.5px] px-2 py-0.5 rounded-full border" style={{ borderColor: 'hsl(var(--divider))', color: 'var(--text-2)' }}>
                            <BookOpen className="w-3 h-3" /> {d.title}
                          </span>
                        ))}
                        {agent.knowledge_documents!.length > 3 && (
                          <span className="text-[10.5px]" style={{ color: 'var(--text-3)' }}>+{agent.knowledge_documents!.length - 3} more</span>
                        )}
                      </div>
                    ) : (
                      <span className="text-[11px]" style={{ color: 'var(--text-4)' }}>Business-wide only</span>
                    )}
                  </td>
                  <td className="px-5 py-3">
                    <span className={`badge ${agent.is_active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-50 text-slate-600 border-slate-200'}`}>
                      {agent.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-[13px]" style={{ color: 'var(--text-3)' }}>
                    {format(new Date(agent.created_at), 'MMM d, yyyy')}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="relative inline-block" style={{ zIndex: actionMenuId === agent.id ? 50 : 1 }}>
                      <button
                        onClick={() => setActionMenuId(actionMenuId === agent.id ? null : agent.id)}
                        className="p-1.5 rounded-lg hover:bg-[var(--bg-raised)] transition-colors"
                      >
                        <MoreHorizontal className="w-4 h-4" style={{ color: 'var(--text-3)' }} />
                      </button>
                      <AnimatePresence>
                        {actionMenuId === agent.id && (
                          <motion.div
                            initial={{ opacity: 0, scale: 0.95, y: -4 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.95, y: -4 }}
                            className="absolute right-0 top-full mt-1 w-40 rounded-lg border py-1"
                            style={{ background: 'var(--bg-surface)', borderColor: 'hsl(var(--divider))', boxShadow: 'var(--shadow-dropdown)', zIndex: 60 }}
                          >
                            <button
                              onClick={() => openEdit(agent)}
                              className="w-full flex items-center gap-2 px-3 py-2 text-[13px] hover:bg-[var(--bg-raised)] transition-colors"
                              style={{ color: 'var(--text-2)' }}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              Edit
                            </button>
                            <button
                              onClick={() => toggleActive(agent)}
                              className="w-full flex items-center gap-2 px-3 py-2 text-[13px] hover:bg-[var(--bg-raised)] transition-colors"
                              style={{ color: 'var(--text-2)' }}
                            >
                              {agent.is_active ? <PowerOff className="w-3.5 h-3.5" /> : <Power className="w-3.5 h-3.5" />}
                              {agent.is_active ? 'Deactivate' : 'Activate'}
                            </button>
                            <div className="my-1 border-t" style={{ borderColor: 'hsl(var(--divider))' }} />
                            <button
                              onClick={() => deleteAgent(agent.id)}
                              className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-red-500 hover:bg-red-50 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Delete
                            </button>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <AnimatePresence>
        {dialogOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/50 z-40"
              onClick={() => setDialogOpen(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="fixed inset-0 z-50 flex items-center justify-center p-4"
            >
              <div className="card-raised w-full max-w-lg p-6 max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-5">
                  <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-1)' }}>
                    {editingAgent ? 'Edit Agent' : 'Create Agent'}
                  </h2>
                  <button onClick={() => setDialogOpen(false)} className="p-1 rounded-lg hover:bg-[var(--bg-raised)]">
                    <X className="w-4 h-4" style={{ color: 'var(--text-3)' }} />
                  </button>
                </div>
                <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                  {error && (
                    <div className="p-3 rounded-lg text-[12px] bg-red-50 text-red-700 border border-red-200">
                      {error}
                    </div>
                  )}
                  <div>
                    <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                      Agent Name
                    </label>
                    <input {...register('name')} placeholder="e.g. Sarah - Luxury Specialist" className="input-field" />
                    {errors.name && <p className="text-[12px] text-red-500 mt-1">{errors.name.message}</p>}
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                      Description (optional)
                    </label>
                    <input {...register('description')} placeholder="Short tagline shown in selectors" className="input-field" />
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                      System Prompt
                    </label>
                    <textarea
                      {...register('system_prompt')}
                      placeholder="Instructions, tone, and speciality for this AI agent..."
                      rows={5}
                      className="input-field resize-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                      Bot-specific knowledge
                    </label>
                    <p className="text-[11px] mb-2" style={{ color: 'var(--text-3)' }}>
                      Add documents that only this agent should use (in addition to business-wide knowledge from the Knowledge tab).
                    </p>

                    <div className="space-y-2 mb-3 max-h-40 overflow-y-auto rounded-lg border p-3" style={{ borderColor: 'hsl(var(--divider))' }}>
                      {allDocs.filter((doc) => !doc.agent_id || doc.agent_id === editingAgent?.id).length > 0 ? (
                        allDocs
                          .filter((doc) => !doc.agent_id || doc.agent_id === editingAgent?.id)
                          .map((doc) => (
                            <label key={doc.id} className="flex items-center gap-2 text-[12px] cursor-pointer" style={{ color: 'var(--text-2)' }}>
                              <input
                                type="checkbox"
                                checked={selectedDocIds.includes(doc.id)}
                                onChange={() => toggleDoc(doc.id)}
                                className="rounded border-gray-300"
                              />
                              <span>{doc.title}</span>
                            </label>
                          ))
                      ) : (
                        <p className="text-[11px]" style={{ color: 'var(--text-4)' }}>
                          No available knowledge documents yet.
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowAddDocForAgent(!showAddDocForAgent)}
                      disabled={!editingAgent}
                      className="flex items-center gap-2 px-4 py-2 rounded-lg text-[12.5px] font-semibold text-white mb-3 disabled:opacity-60 disabled:cursor-not-allowed"
                      style={{ background: 'var(--teal-600)', border: 'none', cursor: editingAgent ? 'pointer' : 'not-allowed' }}
                      title={!editingAgent ? 'Save the agent before adding a new knowledge document' : undefined}
                    >
                      <Plus className="w-4 h-4" /> Add document
                    </button>

                    {!editingAgent && (
                      <p className="text-[11px] mb-3" style={{ color: 'var(--text-4)' }}>
                        Save the agent first to add a brand-new knowledge document.
                      </p>
                    )}

                    {showAddDocForAgent && editingAgent && (
                      <div className="border rounded-lg p-4 mb-3 space-y-3" style={{ borderColor: 'hsl(var(--divider))', background: 'var(--bg-raised)' }}>
                        <input
                          className="input-field"
                          placeholder="Document title"
                          value={newDocTitle}
                          onChange={(e) => setNewDocTitle(e.target.value)}
                        />
                        <textarea
                          className="input-field"
                          rows={6}
                          placeholder="Paste document content..."
                          value={newDocContent}
                          onChange={(e) => setNewDocContent(e.target.value)}
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              if (!newDocTitle.trim() || !newDocContent.trim() || !editingAgent) return
                              setAddingDoc(true)
                              try {
                                const supabase = createClient()
                                const { data: { user } } = await supabase.auth.getUser()
                                if (!user) return
                                const { data: business } = await supabase.from('businesses').select('id').eq('user_id', user.id).single()
                                if (!business) return

                                const res = await supabase.from('ai_knowledge_documents').insert({
                                  business_id: business.id,
                                  agent_id: editingAgent.id,
                                  title: newDocTitle.trim(),
                                  content: newDocContent.trim(),
                                }).select().single()

                                if (res.error) {
                                  addToast({ title: res.error.message, type: 'error', variant: 'compact' })
                                } else {
                                  const createdDoc = res.data as KnowledgeDoc | null
                                  if (createdDoc?.id) {
                                    setSelectedDocIds((prev) => (prev.includes(createdDoc.id) ? prev : [...prev, createdDoc.id]))
                                  }
                                  addToast({ title: 'Document added to agent', type: 'success', variant: 'compact' })
                                  setNewDocTitle('')
                                  setNewDocContent('')
                                  setShowAddDocForAgent(false)
                                  fetchAgents()
                                }
                              } catch (e) {
                                addToast({ title: 'Failed to add document', type: 'error', variant: 'compact' })
                              }
                              setAddingDoc(false)
                            }}
                            disabled={addingDoc || !newDocTitle.trim() || !newDocContent.trim()}
                            className="btn-primary"
                          >
                            {addingDoc ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Save document'}
                          </button>
                          <button type="button" onClick={() => { setShowAddDocForAgent(false); setNewDocTitle(''); setNewDocContent('') }} className="btn-secondary">Cancel</button>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button type="button" onClick={() => setDialogOpen(false)} className="btn-secondary">
                      Cancel
                    </button>
                    <button type="submit" disabled={submitting} className="btn-primary">
                      {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : editingAgent ? 'Save Changes' : 'Create Agent'}
                    </button>
                  </div>
                </form>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}
