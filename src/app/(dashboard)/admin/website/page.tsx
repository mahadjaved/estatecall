'use client'

import { useState, useEffect, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Globe, Save, ExternalLink, Loader2, Check, ChevronDown, ChevronRight,
  Plus, Trash2, Upload, X,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import {
  WEBSITE_TEMPLATES, WEBSITE_FONTS, ACCENT_PRESETS,
  type Website, type WebsiteSection, type WebsiteTestimonial, type WebsiteStat, type WebsiteSocial, type Listing,
} from '@/types'
import SitePreview from './site-preview'
import { getAccessibleBusiness } from '@/lib/business/access'
import { useModuleAccess } from '@/hooks/use-business-access'
import { announceWebsiteState } from '@/hooks/use-website-enabled'
import { ORB_CLEARANCE, useOrbClearance } from '@/hooks/use-assistant-corner'

interface Business { id: string; slug: string; name: string }
interface Agent { id: string; name: string; description: string | null; is_active: boolean }

function Section({ title, children, defaultOpen = false }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="border-b" style={{ borderColor: 'hsl(var(--divider))' }}>
      <button onClick={() => setOpen(!open)} className="w-full flex items-center justify-between px-4 py-3 text-[13px] font-semibold hover:bg-[var(--bg-raised)] transition-colors" style={{ color: 'var(--text-1)' }}>
        {title}
        {open ? <ChevronDown className="w-4 h-4" style={{ color: 'var(--text-4)' }} /> : <ChevronRight className="w-4 h-4" style={{ color: 'var(--text-4)' }} />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="px-4 pb-4 space-y-3">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <label className="block text-[11px] font-semibold uppercase tracking-wider mb-1" style={{ color: 'var(--text-3)' }}>{children}</label>
}

function TextInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return <input className="w-full text-[12px] px-3 py-2 rounded-lg border outline-none" style={{ borderColor: 'hsl(var(--divider))', color: 'var(--text-1)' }} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
}

function TextArea({ value, onChange, placeholder, rows = 3 }: { value: string; onChange: (v: string) => void; placeholder?: string; rows?: number }) {
  return <textarea className="w-full text-[12px] px-3 py-2 rounded-lg border outline-none resize-none" style={{ borderColor: 'hsl(var(--divider))', color: 'var(--text-1)' }} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} rows={rows} />
}

export default function WebsiteBuilderPage() {
  // The in-app assistant's orb floats over the bottom-right corner. On a
  // phone this column fills the screen, so its last section gets room to
  // scroll clear of the orb; on wider screens it is nowhere near and gets none.
  const settingsRef = useOrbClearance()
  const { canEdit } = useModuleAccess('website')
  const [website, setWebsite] = useState<Website | null>(null)
  const [business, setBusiness] = useState<Business | null>(null)
  const [listings, setListings] = useState<Listing[]>([])
  const [agents, setAgents] = useState<Agent[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [uploadingLogo, setUploadingLogo] = useState(false)

  const fetchData = useCallback(async () => {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setLoading(false); return }

    const biz = await getAccessibleBusiness(supabase, user, 'id, slug, name')
    if (!biz) { setLoading(false); return }
    setBusiness({ id: biz.id, slug: biz.slug || '', name: biz.name })

    const [listingsRes, agentsRes, siteRes] = await Promise.all([
      supabase.from('listings').select('*').eq('business_id', biz.id).eq('is_active', true).eq('is_featured', true).order('created_at', { ascending: false }),
      supabase.from('agents').select('id, name, description, is_active').eq('business_id', biz.id).eq('is_active', true),
      supabase.from('websites').select('*').eq('business_id', biz.id).single(),
    ])

    setListings((listingsRes.data ?? []) as Listing[])
    setAgents((agentsRes.data ?? []) as Agent[])

    if (siteRes.data) {
      setWebsite(siteRes.data as unknown as Website)
    } else {
      const { data: newSite } = await supabase.from('websites').insert({ business_id: biz.id, is_published: true, is_primary: true }).select().single()
      if (newSite) setWebsite(newSite as unknown as Website)
    }
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  const update = (field: string, value: unknown) => {
    if (!website) return
    setWebsite({ ...website, [field]: value } as Website)
  }

  const handleSave = async () => {
    if (!website || !canEdit) return
    setSaving(true)
    const supabase = createClient()
    const { id, ...data } = website
    let { error } = await supabase.from('websites').update(data).eq('id', id)
    if (error) {
      // Graceful fallback: if the luxury-fields migration has not been
      // applied yet, retry without the new columns so saving still works.
      const { hero_image_url, stats, social, ...legacy } = data as Record<string, unknown>
      const res = await supabase.from('websites').update(legacy).eq('id', id)
      error = res.error
    }
    setSaving(false)
    if (!error) {
      setSaved(true)
      // Let the sidebar, listings page and search react to the toggle right
      // away instead of waiting for the next refetch.
      announceWebsiteState(website.is_published !== false)
      setTimeout(() => setSaved(false), 2000)
    }
  }

  const handleHeroUpload = async (file: File) => {
    if (!business || !website || !canEdit) return
    setUploadingLogo(true)
    const supabase = createClient()
    const ext = file.name.split('.').pop() ?? 'jpg'
    const path = `sites/${business.id}/hero.${ext}`
    const { error } = await supabase.storage.from('listings').upload(path, file, { upsert: true })
    if (!error) {
      const { data: urlData } = supabase.storage.from('listings').getPublicUrl(path)
      update('hero_image_url', urlData.publicUrl)
    }
    setUploadingLogo(false)
  }

  const stats = (website?.stats || []) as WebsiteStat[]
  const addStat = () => update('stats', [...stats, { value: '', label: '' }])
  const updateStat = (index: number, key: keyof WebsiteStat, value: string) => {
    const items = [...stats]
    items[index] = { ...items[index], [key]: value }
    update('stats', items)
  }
  const removeStat = (index: number) => update('stats', stats.filter((_, i) => i !== index))

  const social = (website?.social || {}) as WebsiteSocial
  const updateSocial = (key: keyof WebsiteSocial, value: string) => update('social', { ...social, [key]: value })


  const handleLogoUpload = async (file: File) => {
    if (!business || !website || !canEdit) return
    setUploadingLogo(true)
    const supabase = createClient()
    const ext = file.name.split('.').pop() ?? 'png'
    const path = `logos/${business.id}/logo.${ext}`
    const { error } = await supabase.storage.from('listings').upload(path, file, { upsert: true })
    if (!error) {
      const { data: urlData } = supabase.storage.from('listings').getPublicUrl(path)
      update('logo_url', urlData.publicUrl)
    }
    setUploadingLogo(false)
  }

  const addListItem = (field: 'services' | 'faq' | 'team' | 'partners') => {
    const items = [...((website?.[field] as WebsiteSection[]) || []), { title: '', description: '' }]
    update(field, items)
  }

  const updateListItem = (field: 'services' | 'faq' | 'team' | 'partners', index: number, key: string, value: string) => {
    const items = [...((website?.[field] as WebsiteSection[]) || [])]
    items[index] = { ...items[index], [key]: value }
    update(field, items)
  }

  const removeListItem = (field: 'services' | 'faq' | 'team' | 'partners', index: number) => {
    const items = ((website?.[field] as WebsiteSection[]) || []).filter((_, i) => i !== index)
    update(field, items)
  }

  const addTestimonial = () => {
    const items = [...(website?.testimonials || []), { name: '', role: '', text: '' }]
    update('testimonials', items)
  }

  const updateTestimonial = (index: number, key: string, value: string) => {
    const items = [...(website?.testimonials || [])]
    items[index] = { ...items[index], [key]: value }
    update('testimonials', items)
  }

  const removeTestimonial = (index: number) => {
    const items = (website?.testimonials || []).filter((_, i) => i !== index)
    update('testimonials', items)
  }

  if (loading) return <div className="flex items-center justify-center h-64"><Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--teal-600)' }} /></div>
  if (!website || !business) return <div className="text-center py-20 text-[14px]" style={{ color: 'var(--text-3)' }}>Complete your business setup first.</div>

  const previewUrl = '/'

  return (
    <div className="flex h-full min-h-0 flex-1">
      <div ref={settingsRef} className="w-[380px] shrink-0 overflow-y-auto border-r" style={{ borderColor: 'hsl(var(--divider))', background: 'var(--bg-surface)' }}>
        <div className="p-4 border-b flex items-center gap-2 sticky top-0 z-10" style={{ borderColor: 'hsl(var(--divider))', background: 'var(--bg-surface)' }}>
          <Globe className="w-5 h-5" style={{ color: 'var(--teal-600)' }} />
          <div className="flex-1">
            <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>Website Builder</div>
            <div className="text-[11px]" style={{ color: 'var(--text-3)' }}>
              {website.is_published
                ? <>Your custom website is live at{' '}<a href={previewUrl} target="_blank" rel="noopener noreferrer" className="font-medium underline" style={{ color: 'var(--teal-600)' }}>{previewUrl}</a></>
                : 'Custom website is disabled — visitors are redirected to the dashboard.'
              }
            </div>
          </div>
        </div>

        {/* Enable / Disable toggle */}
        <div className="p-4 border-b" style={{ borderColor: 'hsl(var(--divider))' }}>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[12px] font-semibold" style={{ color: 'var(--text-1)' }}>Custom Website</div>
              <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-4)' }}>
                {website.is_published
                  ? 'Homepage shows your custom site. Listings, chat & AI listing knowledge are active.'
                  : 'Homepage redirects to dashboard. Listings page is off. Bot uses Knowledge Base only. Widget & Website Import still work.'
                }
              </div>
            </div>
            <button
              onClick={() => update('is_published', !website.is_published)}
              className="relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-offset-2 shrink-0"
              style={{
                background: website.is_published ? 'var(--teal-600)' : '#CBD5E1',
              }}
              role="switch"
              aria-checked={website.is_published}
              aria-label="Enable or disable custom website"
            >
              <span
                className="inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform duration-200"
                style={{ transform: website.is_published ? 'translateX(24px)' : 'translateX(4px)' }}
              />
            </button>
          </div>
        </div>

        <div className="p-4 border-b space-y-2" style={{ borderColor: 'hsl(var(--divider))' }}>
          <div className="flex items-center gap-2">
            <button onClick={handleSave} disabled={saving || !canEdit} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[12px] font-semibold text-white disabled:opacity-50" style={{ background: 'var(--teal-600)' }}>
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : saved ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
              {saved ? 'Saved!' : 'Save'}
            </button>
            <a href={previewUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[12px] font-medium border" style={{ borderColor: 'hsl(var(--divider))', color: 'var(--text-2)' }}>
              <ExternalLink className="w-3.5 h-3.5" /> View Live
            </a>
          </div>
        </div>

        <Section title="Design" defaultOpen>
          <div>
            <FieldLabel>Template</FieldLabel>
            <div className="grid grid-cols-2 gap-2">
              {WEBSITE_TEMPLATES.map((t) => (
                <button key={t.value} onClick={() => update('template', t.value)} className="p-3 rounded-lg border text-left transition-all" style={{ borderColor: website.template === t.value ? 'var(--teal-500)' : 'hsl(var(--divider))', boxShadow: website.template === t.value ? '0 0 0 1px var(--teal-500)' : 'none' }}>
                  <div className="w-full h-10 rounded mb-2 flex items-end p-1.5 gap-1" style={{ background: t.value === 'atelier' ? '#FAFAF8' : '#121110', border: '1px solid hsl(var(--divider))' }}>
                    <span className="h-1.5 w-6 rounded-full" style={{ background: t.value === 'atelier' ? '#1C1B19' : '#F2EFE9' }} />
                    <span className="h-1.5 w-3 rounded-full" style={{ background: '#9A7B4F' }} />
                  </div>
                  <div className="text-[11px] font-semibold" style={{ color: 'var(--text-1)' }}>{t.label}</div>
                  <div className="text-[9px] leading-tight mt-0.5" style={{ color: 'var(--text-4)' }}>{t.desc}</div>
                </button>
              ))}
            </div>
          </div>
          <div>
            <FieldLabel>Accent Tone</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {ACCENT_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  title={preset.label}
                  onClick={() => update('primary_color', preset.value)}
                  className="w-7 h-7 rounded-full border transition-transform hover:scale-110"
                  style={{ background: preset.value, borderColor: website.primary_color.toLowerCase() === preset.value.toLowerCase() ? 'var(--teal-500)' : 'hsl(var(--divider))', boxShadow: website.primary_color.toLowerCase() === preset.value.toLowerCase() ? '0 0 0 2px var(--bg-surface), 0 0 0 3.5px var(--teal-500)' : 'none' }}
                />
              ))}
              <label className="w-7 h-7 rounded-full border border-dashed flex items-center justify-center cursor-pointer relative overflow-hidden" style={{ borderColor: 'hsl(var(--divider))' }} title="Custom color">
                <span className="text-[10px]" style={{ color: 'var(--text-4)' }}>+</span>
                <input type="color" value={website.primary_color} onChange={(e) => update('primary_color', e.target.value)} className="absolute inset-0 opacity-0 cursor-pointer" />
              </label>
            </div>
            <p className="text-[10px] mt-1.5" style={{ color: 'var(--text-4)' }}>
              {ACCENT_PRESETS.find((p) => p.value.toLowerCase() === website.primary_color.toLowerCase())?.label || 'Custom'} — used sparingly across the site.
            </p>
          </div>
          <div>
            <FieldLabel>Body Font</FieldLabel>
            <select value={website.font} onChange={(e) => update('font', e.target.value)} className="w-full text-[12px] px-3 py-2 rounded-lg border outline-none" style={{ borderColor: 'hsl(var(--divider))', color: 'var(--text-1)' }}>
              {WEBSITE_FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
            <p className="text-[10px] mt-1.5" style={{ color: 'var(--text-4)' }}>Headlines are automatically set in a paired editorial serif.</p>
          </div>
          <div>
            <FieldLabel>Secondary Color (details)</FieldLabel>
            <div className="flex items-center gap-2">
              <input type="color" value={website.secondary_color} onChange={(e) => update('secondary_color', e.target.value)} className="w-8 h-8 rounded border cursor-pointer" />
              <input className="flex-1 text-[12px] px-2 py-1.5 rounded border font-mono" style={{ borderColor: 'hsl(var(--divider))' }} value={website.secondary_color} onChange={(e) => update('secondary_color', e.target.value)} />
            </div>
          </div>
        </Section>

        <Section title="Branding">
          <div>
            <FieldLabel>Site URL</FieldLabel>
            <div className="flex items-center gap-2">
              <span className="text-[12px]" style={{ color: 'var(--text-3)' }}>Your website is served from the root domain.</span>
            </div>
          </div>
          <div>
            <FieldLabel>Logo</FieldLabel>
            {website.logo_url ? (
              <div className="flex items-center gap-3">
                <img src={website.logo_url} alt="Logo" className="w-12 h-12 rounded-lg object-cover border" style={{ borderColor: 'hsl(var(--divider))' }} />
                <button onClick={() => update('logo_url', null)} className="p-1.5 rounded-lg hover:bg-red-50"><X className="w-4 h-4 text-red-400" /></button>
              </div>
            ) : (
              <label className="flex flex-col items-center justify-center w-full h-24 rounded-lg border-2 border-dashed cursor-pointer hover:bg-[var(--bg-raised)] transition-colors" style={{ borderColor: 'hsl(var(--divider))' }}>
                {uploadingLogo ? <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--text-4)' }} /> : <Upload className="w-5 h-5" style={{ color: 'var(--text-4)' }} />}
                <span className="text-[11px] mt-1" style={{ color: 'var(--text-4)' }}>{uploadingLogo ? 'Uploading...' : 'Click to upload'}</span>
                <span className="text-[10px]" style={{ color: 'var(--text-4)' }}>PNG, JPG, WebP - max 5 MB</span>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleLogoUpload(f) }} />
              </label>
            )}
          </div>
          <div>
            <FieldLabel>Site Title</FieldLabel>
            <TextInput value={website.site_title || ''} onChange={(v) => update('site_title', v)} placeholder="Your business name" />
          </div>
          <div>
            <FieldLabel>Site Description</FieldLabel>
            <TextArea value={website.site_description || ''} onChange={(v) => update('site_description', v)} placeholder="A short tagline shown in search engines and browser tabs." rows={3} />
          </div>
        </Section>

        <Section title="AI Agent">
          <div>
            <FieldLabel>Assigned Agent</FieldLabel>
            <select value={website.agent_id || ''} onChange={(e) => update('agent_id', e.target.value || null)} className="w-full text-[12px] px-3 py-2 rounded-lg border outline-none" style={{ borderColor: 'hsl(var(--divider))', color: 'var(--text-1)' }}>
              <option value="">No agent assigned</option>
              {agents.map((a) => <option key={a.id} value={a.id}>{a.name}{a.description ? ` - ${a.description}` : ''}</option>)}
            </select>
            {agents.length === 0 && <p className="text-[11px] mt-1" style={{ color: 'var(--text-4)' }}>Create agents in the Agents page first.</p>}
          </div>
        </Section>

        <Section title="Hero Section">
          <div>
            <FieldLabel>Hero Image</FieldLabel>
            {website.hero_image_url ? (
              <div className="relative group">
                <img src={website.hero_image_url} alt="Hero" className="w-full h-28 object-cover rounded-lg border" style={{ borderColor: 'hsl(var(--divider))' }} />
                <button onClick={() => update('hero_image_url', null)} className="absolute top-1.5 right-1.5 p-1.5 rounded-lg bg-black/50 hover:bg-red-500/80 transition-colors"><X className="w-3.5 h-3.5 text-white" /></button>
              </div>
            ) : (
              <label className="flex flex-col items-center justify-center w-full h-24 rounded-lg border-2 border-dashed cursor-pointer hover:bg-[var(--bg-raised)] transition-colors" style={{ borderColor: 'hsl(var(--divider))' }}>
                {uploadingLogo ? <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--text-4)' }} /> : <Upload className="w-5 h-5" style={{ color: 'var(--text-4)' }} />}
                <span className="text-[11px] mt-1" style={{ color: 'var(--text-4)' }}>Click to upload a full-bleed photo</span>
                <span className="text-[10px]" style={{ color: 'var(--text-4)' }}>Architectural shots work best · a curated fallback is used if empty</span>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleHeroUpload(f) }} />
              </label>
            )}
            <TextInput value={website.hero_image_url || ''} onChange={(v) => update('hero_image_url', v)} placeholder="…or paste an image URL" />
          </div>
          <div>
            <FieldLabel>Badge Text</FieldLabel>
            <TextInput value={website.hero_badge || ''} onChange={(v) => update('hero_badge', v)} placeholder="Boutique real estate practice" />
          </div>
          <div>
            <FieldLabel>Heading</FieldLabel>
            <TextInput value={website.hero_heading || ''} onChange={(v) => update('hero_heading', v)} placeholder="Considered properties, quietly found." />
          </div>
          <div>
            <FieldLabel>Subheading</FieldLabel>
            <TextArea value={website.hero_subheading || ''} onChange={(v) => update('hero_subheading', v)} placeholder="A boutique practice representing exceptional homes…" rows={3} />
          </div>
        </Section>

        <Section title="Stats Strip">
          <p className="text-[10px]" style={{ color: 'var(--text-4)' }}>Shown in the About section. Defaults are used if left empty.</p>
          {stats.map((stat, i) => (
            <div key={i} className="p-3 rounded-lg border space-y-2" style={{ borderColor: 'hsl(var(--divider))' }}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold" style={{ color: 'var(--text-3)' }}>Stat {i + 1}</span>
                <button onClick={() => removeStat(i)} className="p-1 rounded hover:bg-red-50"><Trash2 className="w-3 h-3 text-red-400" /></button>
              </div>
              <TextInput value={stat.value} onChange={(v) => updateStat(i, 'value', v)} placeholder="15+" />
              <TextInput value={stat.label} onChange={(v) => updateStat(i, 'label', v)} placeholder="Years of Practice" />
            </div>
          ))}
          {stats.length < 4 && (
            <button onClick={addStat} className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--teal-600)' }}>
              <Plus className="w-3.5 h-3.5" /> Add Stat
            </button>
          )}
        </Section>

        <Section title="About Section">
          <div>
            <FieldLabel>Heading</FieldLabel>
            <TextInput value={website.about_heading || ''} onChange={(v) => update('about_heading', v)} placeholder="About Us" />
          </div>
          <div>
            <FieldLabel>Text</FieldLabel>
            <TextArea value={website.about_text || ''} onChange={(v) => update('about_text', v)} placeholder="We are a dedicated real estate team..." rows={4} />
          </div>
        </Section>

        <Section title="Services">
          <div>
            <FieldLabel>Section Heading</FieldLabel>
            <TextInput value={website.services_heading || ''} onChange={(v) => update('services_heading', v)} placeholder="Our Specialties" />
          </div>
          {(website.services || []).map((svc, i) => (
            <div key={i} className="p-3 rounded-lg border space-y-2" style={{ borderColor: 'hsl(var(--divider))' }}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold" style={{ color: 'var(--text-3)' }}>Service {i + 1}</span>
                <button onClick={() => removeListItem('services', i)} className="p-1 rounded hover:bg-red-50"><Trash2 className="w-3 h-3 text-red-400" /></button>
              </div>
              <TextInput value={svc.title} onChange={(v) => updateListItem('services', i, 'title', v)} placeholder="Title" />
              <TextArea value={svc.description || ''} onChange={(v) => updateListItem('services', i, 'description', v)} placeholder="Description" rows={2} />
            </div>
          ))}
          <button onClick={() => addListItem('services')} className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--teal-600)' }}>
            <Plus className="w-3.5 h-3.5" /> Add Service
          </button>
        </Section>

        <Section title="Team Members">
          {(website.team || []).map((member, i) => (
            <div key={i} className="p-3 rounded-lg border space-y-2" style={{ borderColor: 'hsl(var(--divider))' }}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold" style={{ color: 'var(--text-3)' }}>Member {i + 1}</span>
                <button onClick={() => removeListItem('team', i)} className="p-1 rounded hover:bg-red-50"><Trash2 className="w-3 h-3 text-red-400" /></button>
              </div>
              <TextInput value={member.title} onChange={(v) => updateListItem('team', i, 'title', v)} placeholder="Name" />
              <TextInput value={member.description || ''} onChange={(v) => updateListItem('team', i, 'description', v)} placeholder="Role (e.g. Founder & CEO)" />
            </div>
          ))}
          <button onClick={() => addListItem('team')} className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--teal-600)' }}>
            <Plus className="w-3.5 h-3.5" /> Add Team Member
          </button>
        </Section>

        <Section title="Testimonials">
          {(website.testimonials || []).map((t, i) => (
            <div key={i} className="p-3 rounded-lg border space-y-2" style={{ borderColor: 'hsl(var(--divider))' }}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold" style={{ color: 'var(--text-3)' }}>Review {i + 1}</span>
                <button onClick={() => removeTestimonial(i)} className="p-1 rounded hover:bg-red-50"><Trash2 className="w-3 h-3 text-red-400" /></button>
              </div>
              <TextInput value={t.name} onChange={(v) => updateTestimonial(i, 'name', v)} placeholder="Client name" />
              <TextInput value={t.role} onChange={(v) => updateTestimonial(i, 'role', v)} placeholder="Role (e.g. Home Buyer)" />
              <TextArea value={t.text} onChange={(v) => updateTestimonial(i, 'text', v)} placeholder="Review text" rows={2} />
            </div>
          ))}
          <button onClick={addTestimonial} className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--teal-600)' }}>
            <Plus className="w-3.5 h-3.5" /> Add Review
          </button>
        </Section>

        <Section title="Partners & Lenders">
          {(website.partners || []).map((partner, i) => (
            <div key={i} className="p-3 rounded-lg border space-y-2" style={{ borderColor: 'hsl(var(--divider))' }}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold" style={{ color: 'var(--text-3)' }}>Partner {i + 1}</span>
                <button onClick={() => removeListItem('partners', i)} className="p-1 rounded hover:bg-red-50"><Trash2 className="w-3 h-3 text-red-400" /></button>
              </div>
              <TextInput value={partner.title} onChange={(v) => updateListItem('partners', i, 'title', v)} placeholder="Partner name" />
              <TextInput value={partner.description || ''} onChange={(v) => updateListItem('partners', i, 'description', v)} placeholder="Description" />
            </div>
          ))}
          <button onClick={() => addListItem('partners')} className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--teal-600)' }}>
            <Plus className="w-3.5 h-3.5" /> Add Partner
          </button>
        </Section>

        <Section title="FAQ">
          {(website.faq || []).map((item, i) => (
            <div key={i} className="p-3 rounded-lg border space-y-2" style={{ borderColor: 'hsl(var(--divider))' }}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold" style={{ color: 'var(--text-3)' }}>FAQ {i + 1}</span>
                <button onClick={() => removeListItem('faq', i)} className="p-1 rounded hover:bg-red-50"><Trash2 className="w-3 h-3 text-red-400" /></button>
              </div>
              <TextInput value={item.title} onChange={(v) => updateListItem('faq', i, 'title', v)} placeholder="Question" />
              <TextArea value={item.description || ''} onChange={(v) => updateListItem('faq', i, 'description', v)} placeholder="Answer" rows={2} />
            </div>
          ))}
          <button onClick={() => addListItem('faq')} className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--teal-600)' }}>
            <Plus className="w-3.5 h-3.5" /> Add FAQ
          </button>
        </Section>

        <Section title="Contact Info">
          <div>
            <FieldLabel>Heading</FieldLabel>
            <TextInput value={website.contact_heading || ''} onChange={(v) => update('contact_heading', v)} placeholder="Contact Us" />
          </div>
          <div>
            <FieldLabel>Text</FieldLabel>
            <TextArea value={website.contact_text || ''} onChange={(v) => update('contact_text', v)} placeholder="Get in touch..." rows={2} />
          </div>
        </Section>

        <Section title="Footer">
          <div>
            <FieldLabel>Footer Text</FieldLabel>
            <TextInput value={website.footer_text || ''} onChange={(v) => update('footer_text', v)} placeholder="All rights reserved" />
          </div>
        </Section>

        <Section title="Social Links">
          <p className="text-[10px]" style={{ color: 'var(--text-4)' }}>Thin-line icons appear in the footer when a URL is provided.</p>
          <div>
            <FieldLabel>Instagram URL</FieldLabel>
            <TextInput value={social.instagram || ''} onChange={(v) => updateSocial('instagram', v)} placeholder="https://instagram.com/…" />
          </div>
          <div>
            <FieldLabel>Facebook URL</FieldLabel>
            <TextInput value={social.facebook || ''} onChange={(v) => updateSocial('facebook', v)} placeholder="https://facebook.com/…" />
          </div>
          <div>
            <FieldLabel>LinkedIn URL</FieldLabel>
            <TextInput value={social.linkedin || ''} onChange={(v) => updateSocial('linkedin', v)} placeholder="https://linkedin.com/company/…" />
          </div>
          <div>
            <FieldLabel>YouTube URL</FieldLabel>
            <TextInput value={social.youtube || ''} onChange={(v) => updateSocial('youtube', v)} placeholder="https://youtube.com/…" />
          </div>
        </Section>
        <div style={{ height: ORB_CLEARANCE }} />
      </div>

      <div className="flex-1 flex flex-col min-h-0">
        <div className="px-4 py-2 border-b text-[11px] flex items-center gap-2 shrink-0" style={{ borderColor: 'hsl(var(--divider))', background: 'var(--bg-raised)', color: 'var(--text-4)' }}>
          <Globe className="w-3 h-3" /> Preview — {WEBSITE_TEMPLATES.find((t) => t.value === website.template)?.label || (website.template === 'pulse' ? 'Noir' : 'Atelier')} template
          {!website.is_published && (
            <span className="ml-auto px-2 py-0.5 rounded text-[10px] font-semibold" style={{ background: '#FEF3C7', color: '#92400E' }}>
              DISABLED
            </span>
          )}
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto relative">
          {!website.is_published && (
            <div className="absolute inset-0 z-10 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.06)', pointerEvents: 'none' }}>
              <div className="text-center px-6 py-4 rounded-xl" style={{ background: 'var(--bg-surface)', boxShadow: '0 4px 24px rgba(0,0,0,0.08)' }}>
                <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>Website is disabled</div>
                <div className="text-[11px] mt-1" style={{ color: 'var(--text-3)' }}>Enable it above to publish your custom website.</div>
              </div>
            </div>
          )}
          <SitePreview website={website} businessName={business.name} businessSlug={business.slug} listings={listings} />
        </div>
      </div>
    </div>
  )
}
