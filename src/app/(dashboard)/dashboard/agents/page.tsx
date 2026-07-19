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
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'

const agentSchema = z.object({
  name: z.string().min(1, 'Agent name is required'),
  system_prompt: z.string().optional(),
})

type AgentForm = z.infer<typeof agentSchema>

interface Agent {
  id: string
  name: string
  is_active: boolean
  created_at: string
  system_prompt: string | null
}

export default function AgentsPage() {
  const [agents, setAgents] = useState<Agent[]>([])
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingAgent, setEditingAgent] = useState<Agent | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionMenuId, setActionMenuId] = useState<string | null>(null)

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
      .select('*')
      .eq('business_id', business.id)
      .order('created_at', { ascending: false })

    setAgents(data ?? [])
    setLoading(false)
  }, [])

  useEffect(() => {
    fetchAgents()
  }, [fetchAgents])

  const openCreate = () => {
    setEditingAgent(null)
    reset({ name: '', system_prompt: '' })
    setDialogOpen(true)
  }

  const openEdit = (agent: Agent) => {
    setEditingAgent(agent)
    reset({ name: agent.name, system_prompt: agent.system_prompt ?? '' })
    setDialogOpen(true)
    setActionMenuId(null)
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

      let result
      if (editingAgent) {
        result = await supabase
          .from('agents')
          .update({ name: data.name, system_prompt: data.system_prompt || null })
          .eq('id', editingAgent.id)
      } else {
        result = await supabase.from('agents').insert({
          business_id: business.id,
          name: data.name,
          system_prompt: data.system_prompt || null,
        })
      }

      if (result.error) {
        setError(result.error.message)
        setSubmitting(false)
        return
      }

      setDialogOpen(false)
      reset()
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
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>Agents</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>Manage your AI calling agents</p>
        </div>
        <button onClick={openCreate} className="btn-primary">
          <Plus className="w-4 h-4" />
          Create Agent
        </button>
      </div>

      <div className="card-surface">
        <table className="w-full">
          <thead>
            <tr className="border-b" style={{ borderColor: 'var(--border)' }}>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Agent</th>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Status</th>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Created</th>
              <th className="text-right px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <tr key={i} className="border-b last:border-0" style={{ borderColor: 'var(--border)' }}>
                  <td className="px-5 py-3"><div className="w-32 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-16 h-5 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-24 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-8 h-4 rounded shimmer-bg ml-auto" /></td>
                </tr>
              ))
            ) : agents.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-5 py-12 text-center">
                  <Bot className="w-10 h-10 mx-auto mb-3" style={{ color: 'var(--text-4)' }} />
                  <p className="text-[13px] font-medium" style={{ color: 'var(--text-3)' }}>No agents yet</p>
                  <p className="text-[12px] mt-1" style={{ color: 'var(--text-4)' }}>Create your first AI calling agent</p>
                </td>
              </tr>
            ) : (
              agents.map((agent) => (
                <tr key={agent.id} className="border-b last:border-0 hover:bg-[var(--bg-raised)] transition-colors" style={{ borderColor: 'var(--border)' }}>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: 'var(--teal-50)' }}>
                        <Bot className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
                      </div>
                      <span className="text-[13px] font-medium" style={{ color: 'var(--text-1)' }}>{agent.name}</span>
                    </div>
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
                            style={{ background: 'var(--bg-surface)', borderColor: 'var(--border)', boxShadow: 'var(--shadow-dropdown)', zIndex: 60 }}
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
                            <div className="my-1 border-t" style={{ borderColor: 'var(--border)' }} />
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
              <div className="card-raised w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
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
                    <input {...register('name')} placeholder="e.g. Sarah - Listing Agent" className="input-field" />
                    {errors.name && <p className="text-[12px] text-red-500 mt-1">{errors.name.message}</p>}
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                      System Prompt
                    </label>
                    <textarea
                      {...register('system_prompt')}
                      placeholder="Instructions for the AI agent..."
                      rows={4}
                      className="input-field resize-none"
                    />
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
