'use client'

import { useCallback, useEffect, useState } from 'react'
import { format } from 'date-fns'
import {
  Building2,
  Check,
  Loader2,
  Mail,
  Plus,
  StickyNote,
  Tag as TagIcon,
  Trash2,
  User,
  X,
} from 'lucide-react'
import { ORB_CLEARANCE, useOrbClearance } from '@/hooks/use-assistant-corner'
import { ClientWorkDialog } from '@/components/crm/client-work-dialog'
import { useModuleAccess } from '@/hooks/use-business-access'
import { Avatar, WA, contactAddress } from './ui'
import type { Conversation, ContactNote, LeadRef, Tag } from './types'

interface Props {
  conversation: Conversation
  readOnly?: boolean
  onClose: () => void
  onUpdated: (patch: Partial<Conversation>) => void
}

const SWATCHES = ['#25D366', '#2563eb', '#f59e0b', '#ef4444', '#8b5cf6', '#0891b2', '#65a30d', '#db2777']

export default function ContactSidebar({ conversation, readOnly = false, onClose, onUpdated }: Props) {
  const scrollRef = useOrbClearance()
  const { canView: canViewClients } = useModuleAccess('clients')
  const [loading, setLoading] = useState(true)
  const [tags, setTags] = useState<Tag[]>([])
  const [allTags, setAllTags] = useState<Tag[]>([])
  const [notes, setNotes] = useState<ContactNote[]>([])
  const [lead, setLead] = useState<LeadRef | null>(null)

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [company, setCompany] = useState('')
  const [savingProfile, setSavingProfile] = useState(false)
  const [savedProfile, setSavedProfile] = useState(false)
  const [profileError, setProfileError] = useState('')

  const [noteDraft, setNoteDraft] = useState('')
  const [addingNote, setAddingNote] = useState(false)
  const [tagPickerOpen, setTagPickerOpen] = useState(false)
  const [newTagName, setNewTagName] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [detail, tagList] = await Promise.all([
        fetch(`/api/crm/contacts/${conversation.id}`).then((r) => (r.ok ? r.json() : null)),
        fetch('/api/crm/tags').then((r) => (r.ok ? r.json() : null)),
      ])
      if (detail) {
        setTags(detail.tags || [])
        setNotes(detail.notes || [])
        setLead(detail.lead || null)
        setName(detail.contact?.name || '')
        setEmail(detail.contact?.email || '')
        setCompany(detail.contact?.company || '')
      }
      if (tagList) setAllTags(tagList.tags || [])
    } catch {
      /* non-fatal: sidebar just shows empty state */
    }
    setLoading(false)
  }, [conversation.id])

  useEffect(() => {
    load()
  }, [load])

  const saveProfile = async () => {
    setSavingProfile(true)
    setProfileError('')
    try {
      const res = await fetch(`/api/crm/contacts/${conversation.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(name.trim() || lead ? { name } : {}), email, company, version: lead?.version,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Could not save contact profile.')
      setLead(data.lead ?? lead)
      onUpdated({ name: data.contact.name, email: data.contact.email, company: data.contact.company })
      setSavedProfile(true)
      setTimeout(() => setSavedProfile(false), 2000)
    } catch (reason) {
      setProfileError(reason instanceof Error ? reason.message : 'Could not save contact profile.')
    } finally {
      setSavingProfile(false)
    }
  }

  const attachTag = async (tag: Tag) => {
    if (tags.some((t) => t.id === tag.id)) return
    setTags((prev) => [...prev, tag])
    setTagPickerOpen(false)
    await fetch(`/api/crm/contacts/${conversation.id}/tags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag_id: tag.id }),
    })
    onUpdated({ tags: [...tags, tag] })
  }

  const detachTag = async (tagId: string) => {
    const next = tags.filter((t) => t.id !== tagId)
    setTags(next)
    await fetch(`/api/crm/contacts/${conversation.id}/tags?tag_id=${tagId}`, { method: 'DELETE' })
    onUpdated({ tags: next })
  }

  const createAndAttachTag = async () => {
    const label = newTagName.trim()
    if (!label) return
    const color = SWATCHES[allTags.length % SWATCHES.length]
    const res = await fetch('/api/crm/tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: label, color }),
    })
    if (res.ok) {
      const { tag } = await res.json()
      setAllTags((prev) => (prev.some((t) => t.id === tag.id) ? prev : [...prev, tag]))
      setNewTagName('')
      await attachTag(tag)
    }
  }

  const addNote = async () => {
    const text = noteDraft.trim()
    if (!text) return
    setAddingNote(true)
    const res = await fetch(`/api/crm/contacts/${conversation.id}/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: text }),
    })
    if (res.ok) {
      const { note } = await res.json()
      setNotes((prev) => [note, ...prev])
      setNoteDraft('')
    }
    setAddingNote(false)
  }

  const deleteNote = async (noteId: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== noteId))
    await fetch(`/api/crm/contacts/${conversation.id}/notes?note_id=${noteId}`, { method: 'DELETE' })
  }

  const available = allTags.filter((t) => !tags.some((x) => x.id === t.id))

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        background: WA.panel,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        color: WA.textPrimary,
      }}
    >
      <div
        style={{
          padding: '10px 14px',
          background: WA.panel,
          borderBottom: `1px solid ${WA.border}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          minHeight: '60px',
        }}
      >
        <span className="text-[15px] font-semibold" style={{ color: WA.textPrimary }}>
          Contact details
        </span>
        <button onClick={onClose} style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}>
          <X className="w-5 h-5" style={{ color: WA.icon }} />
        </button>
      </div>

      {/* The in-app assistant's orb floats over this panel's bottom-right
          corner. The extra bottom padding lets the last note scroll clear of
          it; without the orb it is the usual 18px. */}
      <div
        ref={scrollRef}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: `18px 14px calc(18px + ${ORB_CLEARANCE})`,
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
        }}
      >
        {!loading && lead && canViewClients && <ClientWorkDialog key={lead.id} clientId={lead.id} clientName={lead.name} />}
        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '30px' }}>
            <Loader2 className="w-5 h-5 animate-spin" style={{ color: WA.icon }} />
          </div>
        ) : (
          <fieldset disabled={readOnly} className="contents">
            {/* Identity */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
              <Avatar name={conversation.name} phone={conversation.phone_number} size={72} />
              <div style={{ textAlign: 'center' }}>
                <div className="text-[15px] font-semibold" style={{ color: WA.textPrimary }}>
                  {conversation.name || contactAddress(conversation)}
                </div>
                <div className="text-[12px]" style={{ color: WA.textSecondary }}>
                  {contactAddress(conversation)}
                </div>
              </div>
            </div>

            {/* Editable profile */}
            <Section icon={<User className="w-3.5 h-3.5" />} title="Profile">
              <SidebarInput placeholder="Full name" value={name} onChange={setName} />
              <SidebarInput placeholder="Email address" value={email} onChange={setEmail} icon={<Mail className="w-3.5 h-3.5" />} />
              <SidebarInput placeholder="Company" value={company} onChange={setCompany} icon={<Building2 className="w-3.5 h-3.5" />} />
              <button
                onClick={saveProfile}
                disabled={savingProfile}
                style={{
                  marginTop: '2px',
                  padding: '7px 12px',
                  borderRadius: '7px',
                  border: 'none',
                  background: savedProfile ? '#16a34a' : WA.green,
                  color: 'white',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: savingProfile ? 'wait' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                {savingProfile ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : savedProfile ? <Check className="w-3.5 h-3.5" /> : null}
                {savedProfile ? 'Saved' : 'Save details'}
              </button>
              {profileError && <p role="alert" className="text-sm text-destructive">{profileError}</p>}
              {lead && (
                <div className="text-[11px]" style={{ color: WA.textSecondary, marginTop: '2px', lineHeight: 1.5 }}>
                  Linked to CRM lead{lead.source ? ` (source: ${lead.source})` : ''}. Changes sync both ways.
                </div>
              )}
            </Section>

            {/* Tags */}
            <Section icon={<TagIcon className="w-3.5 h-3.5" />} title="Tags">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {tags.map((tag) => (
                  <span
                    key={tag.id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '3px 8px',
                      borderRadius: '999px',
                      background: `${tag.color}1f`,
                      color: tag.color,
                      fontSize: '11.5px',
                      fontWeight: 600,
                    }}
                  >
                    {tag.name}
                    <button
                      onClick={() => detachTag(tag.id)}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, display: 'flex' }}
                      aria-label={`Remove ${tag.name}`}
                    >
                      <X className="w-3 h-3" style={{ color: tag.color }} />
                    </button>
                  </span>
                ))}
                <button
                  onClick={() => setTagPickerOpen((v) => !v)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px 9px',
                    borderRadius: '999px',
                    border: `1px dashed ${WA.border}`,
                    background: 'transparent',
                    color: WA.textSecondary,
                    fontSize: '11.5px',
                    cursor: 'pointer',
                  }}
                >
                  <Plus className="w-3 h-3" /> Add
                </button>
              </div>

              {tagPickerOpen && (
                <div
                  style={{
                    marginTop: '8px',
                    border: `1px solid ${WA.border}`,
                    borderRadius: '8px',
                    padding: '8px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  {available.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                      {available.map((tag) => (
                        <button
                          key={tag.id}
                          onClick={() => attachTag(tag)}
                          style={{
                            padding: '3px 8px',
                            borderRadius: '999px',
                            border: 'none',
                            background: `${tag.color}1f`,
                            color: tag.color,
                            fontSize: '11.5px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          {tag.name}
                        </button>
                      ))}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <input
                      placeholder="New tag name"
                      value={newTagName}
                      onChange={(e) => setNewTagName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          createAndAttachTag()
                        }
                      }}
                      style={{
                        flex: 1,
                        padding: '6px 9px',
                        borderRadius: '6px',
                        border: `1px solid ${WA.border}`,
                        fontSize: '12px',
                        outline: 'none',
                        background: 'transparent',
                        color: WA.textPrimary,
                      }}
                    />
                    <button
                      onClick={createAndAttachTag}
                      style={{
                        padding: '0 10px',
                        borderRadius: '6px',
                        border: 'none',
                        background: WA.green,
                        color: 'white',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Create
                    </button>
                  </div>
                </div>
              )}
            </Section>

            {/* Notes */}
            <Section icon={<StickyNote className="w-3.5 h-3.5" />} title="Internal notes">
              <textarea
                rows={3}
                placeholder="Add a private note (never sent to the customer)"
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                style={{
                  width: '100%',
                  resize: 'vertical',
                  padding: '8px 10px',
                  borderRadius: '7px',
                  border: `1px solid ${WA.border}`,
                  fontSize: '12.5px',
                  fontFamily: 'inherit',
                  outline: 'none',
                  background: 'transparent',
                  color: WA.textPrimary,
                }}
              />
              <button
                onClick={addNote}
                disabled={!noteDraft.trim() || addingNote}
                style={{
                  padding: '7px 12px',
                  borderRadius: '7px',
                  border: 'none',
                  background: noteDraft.trim() ? WA.green : 'var(--wa-avatar-bg)',
                  color: 'white',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: noteDraft.trim() && !addingNote ? 'pointer' : 'default',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                {addingNote && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Add note
              </button>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px' }}>
                {notes.length === 0 ? (
                  <div className="text-[11.5px]" style={{ color: WA.textSecondary }}>
                    No notes yet.
                  </div>
                ) : (
                  notes.map((note) => (
                    <div
                      key={note.id}
                      style={{
                        background: 'color-mix(in srgb, #f59e0b 12%, var(--wa-panel))',
                        border: '1px solid color-mix(in srgb, #f59e0b 35%, var(--wa-border))',
                        borderRadius: '7px',
                        padding: '8px 10px',
                      }}
                    >
                      <div
                        className="text-[12.5px]"
                        style={{ color: WA.textPrimary, whiteSpace: 'pre-wrap', lineHeight: 1.5 }}
                      >
                        {note.body}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '5px' }}>
                        <span className="text-[10.5px]" style={{ color: WA.textSecondary }}>
                          {format(new Date(note.created_at), 'MMM d, h:mm a')}
                        </span>
                        <button
                          onClick={() => deleteNote(note.id)}
                          style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, display: 'flex' }}
                          aria-label="Delete note"
                        >
                          <Trash2 className="w-3 h-3" style={{ color: WA.textSecondary }} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Section>
          </fieldset>
        )}
      </div>
    </div>
  )
}

function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: WA.textSecondary }}>
        {icon}
        <span className="text-[11px] font-bold" style={{ letterSpacing: '0.05em', textTransform: 'uppercase' }}>
          {title}
        </span>
      </div>
      {children}
    </div>
  )
}

function SidebarInput({
  placeholder,
  value,
  onChange,
  icon,
}: {
  placeholder: string
  value: string
  onChange: (v: string) => void
  icon?: React.ReactNode
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '7px',
        padding: '7px 10px',
        borderRadius: '7px',
        border: `1px solid ${WA.border}`,
      }}
    >
      {icon && <span style={{ color: WA.textSecondary, display: 'flex' }}>{icon}</span>}
      <input
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{ flex: 1, border: 'none', outline: 'none', fontSize: '12.5px', color: WA.textPrimary, background: 'transparent' }}
      />
    </div>
  )
}
