'use client'

import { useCallback, useEffect, useState } from 'react'
import { format } from 'date-fns'
import { BookOpen, Check, ExternalLink, Globe2, Loader2, Pencil, Plus, Search, Trash2, X, FileText, Info } from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import type { KnowledgeDoc } from './ai-types'
import { cn } from '@/lib/utils'

export default function AiKnowledge() {
  const [docs, setDocs] = useState<KnowledgeDoc[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<KnowledgeDoc | null>(null)
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [saving, setSaving] = useState(false)

  const [probe, setProbe] = useState('')
  const [hits, setHits] = useState<Array<{ id: string; title: string; content: string; rank: number }> | null>(null)
  const [probing, setProbing] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/ai/knowledge')
      if (res.ok) setDocs((await res.json()).documents || [])
    } catch {
      /* keep previous list */
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const openNew = () => {
    setEditing(null)
    setCreating(true)
    setTitle('')
    setContent('')
  }

  const openEdit = (doc: KnowledgeDoc) => {
    setCreating(false)
    setEditing(doc)
    setTitle(doc.title)
    setContent(doc.content)
  }

  const close = () => {
    setCreating(false)
    setEditing(null)
    setTitle('')
    setContent('')
  }

  const save = async () => {
    if (!title.trim() || !content.trim()) {
      addToast({ title: 'Title and content are required', type: 'error', variant: 'compact' })
      return
    }
    setSaving(true)
    try {
      const res = editing
        ? await fetch(`/api/ai/knowledge/${editing.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title, content }),
          })
        : await fetch('/api/ai/knowledge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title, content }),
          })
      const data = await res.json()
      if (!res.ok) addToast({ title: data.error || 'Failed to save', type: 'error', variant: 'compact' })
      else {
        addToast({ title: editing ? 'Document updated' : 'Document added', type: 'success', variant: 'compact' })
        close()
        load()
      }
    } catch {
      addToast({ title: 'Network error', type: 'error', variant: 'compact' })
    }
    setSaving(false)
  }

  const remove = async (doc: KnowledgeDoc) => {
    if (!window.confirm(`Delete "${doc.title}"? This cannot be undone.`)) return
    setDocs((prev) => prev.filter((d) => d.id !== doc.id))
    await fetch(`/api/ai/knowledge/${doc.id}`, { method: 'DELETE' })
  }

  const runProbe = async () => {
    if (!probe.trim()) return
    setProbing(true)
    setHits(null)
    try {
      const res = await fetch('/api/ai/knowledge?probe=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: probe }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) setHits(data.hits || [])
      else addToast({ title: data.error || 'Retrieval test failed', type: 'error', variant: 'compact' })
    } catch {
      addToast({ title: 'Retrieval test failed', type: 'error', variant: 'compact' })
    }
    setProbing(false)
  }

  return (
    <div className="max-w-4xl space-y-8 pb-20">
      {/* Search/Test Section */}
      <section className="bg-card border rounded-xl overflow-hidden shadow-sm">
        <div className="p-6 border-b bg-muted/20">
           <h2 className="font-semibold flex items-center gap-2"><Search className="w-4 h-4 text-primary" /> Retrieval Testing</h2>
           <p className="text-xs text-muted-foreground mt-1">Verify exactly which documentation the AI will reference for specific queries.</p>
        </div>
        <div className="p-6 space-y-4">
           <div className="flex gap-2">
              <input
                className="input-field"
                placeholder="Ask a test question..."
                value={probe}
                onChange={(e) => setProbe(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && runProbe()}
              />
              <button
                onClick={runProbe}
                disabled={probing || !probe.trim()}
                className="btn-primary min-w-[100px]"
              >
                {probing ? <Loader2 className="w-4 h-4 animate-spin" /> : "Search"}
              </button>
           </div>

           {hits && (
             <div className="space-y-3 pt-2">
                {hits.length === 0 ? (
                  <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-900/30 text-amber-800 dark:text-amber-400 text-sm flex gap-3">
                     <Info className="w-4 h-4 shrink-0 mt-0.5" />
                     <p>No matches found. The AI would rely solely on its general knowledge for this query.</p>
                  </div>
                ) : (
                  <div className="grid gap-3">
                    {hits.map((h) => (
                      <div key={h.id} className="p-4 rounded-lg border bg-muted/20 space-y-2">
                         <div className="flex justify-between items-center">
                            <h4 className="text-sm font-bold">{h.title}</h4>
                            <span className="text-[10px] font-mono bg-primary/10 text-primary px-1.5 py-0.5 rounded uppercase tracking-widest">
                               Rank {h.rank.toFixed(3)}
                            </span>
                         </div>
                         <p className="text-xs text-muted-foreground leading-relaxed italic">
                            "...{h.content}..."
                         </p>
                      </div>
                    ))}
                  </div>
                )}
             </div>
           )}
        </div>
      </section>

      {/* Documents List */}
      <section className="bg-card border rounded-xl overflow-hidden shadow-sm">
        <div className="p-6 border-b bg-muted/20 flex items-center justify-between">
           <div>
              <h2 className="font-semibold flex items-center gap-2"><FileText className="w-4 h-4 text-primary" /> Knowledge Repository</h2>
              <p className="text-xs text-muted-foreground mt-1">Manage documents that ground the AI's responses. These are available to all AI agents. Bot-specific knowledge can be added when editing individual agents.</p>
           </div>
           <button onClick={openNew} className="btn-primary h-9 px-4 text-xs">
              <Plus className="w-4 h-4 mr-2" /> Add Document
           </button>
        </div>

        <div className="p-6">
           {loading ? (
             <div className="flex justify-center py-12">
                <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
             </div>
           ) : docs.length === 0 && !creating ? (
             <div className="text-center py-12 space-y-4">
                <div className="w-16 h-16 bg-muted rounded-full flex items-center justify-center mx-auto text-muted-foreground">
                   <BookOpen className="w-8 h-8" />
                </div>
                <div>
                   <p className="font-medium text-muted-foreground">No documents added yet</p>
                   <p className="text-xs text-muted-foreground/60 max-w-[200px] mx-auto mt-1">Upload FAQs or policy documents to train your AI.</p>
                </div>
             </div>
           ) : (
             <div className="grid gap-4">
                {docs.map((doc) => (
                  <div key={doc.id} className="flex items-start gap-4 p-4 rounded-xl border bg-card hover:border-primary/50 transition-colors group">
                     <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary transition-colors">
                        <FileText className="w-5 h-5" />
                     </div>
                     <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                           <h3 className="text-sm font-bold truncate">{doc.title}</h3>
                           {doc.source_type === 'website_import' && (
                             <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-primary bg-primary/10 px-2 py-0.5 rounded">
                               <Globe2 className="w-3 h-3" /> Website
                             </span>
                           )}
                        </div>
                        <p className="text-xs text-muted-foreground line-clamp-1 mt-1">{doc.content}</p>
                        {doc.source_url && (
                          <a href={doc.source_url} target="_blank" rel="noreferrer" className="text-[11px] text-primary hover:underline flex items-center gap-1 truncate mt-2">
                            {doc.source_url} <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        )}
                        <div className="flex flex-wrap items-center gap-3 mt-3">
                           <span className="text-[10px] font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded">
                              {doc.chunk_count} Chunks
                           </span>
                           {doc.crawl_version ? (
                             <span className="text-[10px] font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded">
                                Crawl v{doc.crawl_version}
                             </span>
                           ) : null}
                           {doc.imported_at ? (
                             <span className="text-[10px] text-muted-foreground">
                                Imported {format(new Date(doc.imported_at), 'MMM d, yyyy')}
                             </span>
                           ) : null}
                           <span className="text-[10px] text-muted-foreground">
                              Updated {format(new Date(doc.updated_at), 'MMM d, yyyy')}
                           </span>
                        </div>
                     </div>
                     <div className="flex gap-1">
                        <button onClick={() => openEdit(doc)} className="p-2 hover:bg-muted rounded-md text-muted-foreground transition-colors">
                           <Pencil className="w-4 h-4" />
                        </button>
                        <button onClick={() => remove(doc)} className="p-2 hover:bg-destructive/10 rounded-md text-destructive transition-colors">
                           <Trash2 className="w-4 h-4" />
                        </button>
                     </div>
                  </div>
                ))}
             </div>
           )}
        </div>
      </section>

      {/* Modal / Overlay for Edit/New */}
      {(creating || editing) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
           <div className="bg-card border rounded-2xl shadow-2xl w-full max-w-2xl animate-in zoom-in-95 duration-200 overflow-hidden">
              <div className="p-6 border-b flex items-center justify-between bg-muted/20">
                 <h3 className="font-bold">{editing ? 'Edit Document' : 'New Document'}</h3>
                 <button onClick={close} className="p-1 hover:bg-muted rounded-full"><X className="w-5 h-5" /></button>
              </div>
              <div className="p-6 space-y-6">
                 <div className="space-y-2">
                    <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Document Title</label>
                    <input 
                      className="input-field" 
                      placeholder="e.g. Refund Policy or Neighborhood Guide" 
                      value={title} 
                      onChange={(e) => setTitle(e.target.value)} 
                    />
                 </div>
                 <div className="space-y-2">
                    <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Content</label>
                    <textarea 
                      className="input-field min-h-[300px] resize-y font-sans leading-relaxed" 
                      placeholder="Paste your source text here..." 
                      value={content} 
                      onChange={(e) => setContent(e.target.value)} 
                    />
                    <p className="text-[10px] text-muted-foreground italic">Documents are automatically split into manageable chunks for the AI's context window.</p>
                 </div>
              </div>
              <div className="p-6 border-t flex justify-end gap-3 bg-muted/20">
                 <button onClick={close} className="btn-secondary">Cancel</button>
                 <button onClick={save} disabled={saving} className="btn-primary min-w-[120px]">
                    {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Check className="w-4 h-4 mr-2" />}
                    {editing ? 'Update' : 'Save'} Document
                 </button>
              </div>
           </div>
        </div>
      )}
    </div>
  )
}
