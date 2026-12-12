'use client'

import { useState, useEffect, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { X, Loader2, Plus, Upload, Image as ImageIcon } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { listingSchema, type ListingFormData } from '@/validations'
import {
  PROPERTY_TYPES,
  LISTING_TYPES,
  LISTING_STATUSES,
  AVAILABLE_FEATURES,
  type Listing,
} from '@/types'
import { Button } from '@/components/ui/button'
import { requireWrittenRow } from '@/lib/crm/write-result'
import { useModuleAccess } from '@/hooks/use-business-access'
import { getAccessibleBusiness } from '@/lib/business/access'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface Props {
  listing: Listing | null
  agents: { id: string; name: string }[]
  focusPhotos?: boolean
  returnFocus?: HTMLButtonElement | null
  onClose: () => void
  onSaved: (saved: Listing) => void
}

async function compressImage(file: File, max_size_mb = 5): Promise<File> {
  if (file.size <= max_size_mb * 1024 * 1024) return file

  return new Promise((resolve) => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      let { width, height } = img
      const maxDim = 1920
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height)
        width = Math.round(width * ratio)
        height = Math.round(height * ratio)
      }
      canvas.width = width
      canvas.height = height
      ctx.drawImage(img, 0, 0, width, height)
      canvas.toBlob((blob) => {
        URL.revokeObjectURL(url)
        if (blob) {
          resolve(new File([blob], file.name, { type: 'image/jpeg' }))
        } else {
          resolve(file)
        }
      }, 'image/jpeg', 0.8)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(file)
    }
    img.src = url
  })
}

export default function ListingFormModal({ listing, agents, focusPhotos, returnFocus, onClose, onSaved }: Props) {
  const { canEdit } = useModuleAccess('listings')
  const submitPending = useRef(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedFeatures, setSelectedFeatures] = useState<string[]>(listing?.features || [])
  const [customFeature, setCustomFeature] = useState('')
  const [photos, setPhotos] = useState<string[]>(listing?.photos || [])
  const [uploading, setUploading] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const uploadPending = useRef(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const photoButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    setPhotos(listing?.photos || [])
  }, [listing])

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ListingFormData>({
    resolver: zodResolver(listingSchema),
    defaultValues: {
      title: listing?.title || '',
      description: listing?.description || '',
      property_type: listing?.property_type || 'house',
      listing_type: listing?.listing_type || 'for_sale',
      status: listing?.status || 'available',
      street_address: listing?.street_address || '',
      city: listing?.city || '',
      state: listing?.state || '',
      zip: listing?.zip || '',
      price: listing?.price ?? undefined,
      bedrooms: listing?.bedrooms ?? undefined,
      bathrooms: listing?.bathrooms ?? undefined,
      area_sqft: listing?.area_sqft ?? undefined,
      parking: listing?.parking ?? undefined,
      year_built: listing?.year_built ?? undefined,
      virtual_tour_url: listing?.virtual_tour_url || '',
      features: listing?.features || [],
      agent_id: listing?.agent_id || '',
      is_active: listing?.is_active ?? true,
      is_featured: listing?.is_featured ?? false,
    },
  })

  const addFeature = (feature: string) => {
    if (feature && !selectedFeatures.includes(feature)) {
      setSelectedFeatures([...selectedFeatures, feature])
    }
  }

  const removeFeature = (feature: string) => {
    setSelectedFeatures(selectedFeatures.filter((f) => f !== feature))
  }

  const addCustomFeature = () => {
    if (customFeature.trim()) {
      addFeature(customFeature.trim())
      setCustomFeature('')
    }
  }

  const handlePhotoUpload = async (files: FileList | null) => {
    if (!files?.length || uploadPending.current || submitPending.current) return
    uploadPending.current = true
    setUploading(true)
    setError(null)
    const newPhotos: string[] = []
    let failures = 0

    try {
      const storage = createClient().storage.from('listing-photos')
      for (const file of Array.from(files)) {
        try {
          const compressed = await compressImage(file)
          const fileName = `${crypto.randomUUID()}_${file.name.replace(/[^a-zA-Z0-9.]/g, '_')}`
          const { data, error: uploadError } = await storage.upload(fileName, compressed, {
            contentType: compressed.type || undefined,
          })
          if (uploadError || !data) throw uploadError ?? new Error('Upload failed')
          newPhotos.push(storage.getPublicUrl(data.path).data.publicUrl)
        } catch {
          failures++
        }
      }
      setPhotos((current) => [...current, ...newPhotos])
      if (failures) setError(failures === 1 ? 'One photo couldn’t be uploaded.' : `${failures} photos couldn’t be uploaded.`)
    } catch {
      setError('Couldn’t upload photos.')
    } finally {
      uploadPending.current = false
      setUploading(false)
    }
  }

  const removePhoto = (index: number) => {
    setPhotos(photos.filter((_, i) => i !== index))
  }

  const onSubmit = async (data: ListingFormData) => {
    if (!canEdit || submitPending.current) return
    submitPending.current = true
    setSubmitting(true)
    setError(null)
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Sign in again to continue.')

      const business = await getAccessibleBusiness(supabase, user, 'id')

      if (!business) throw new Error('No accessible agency was found.')

      const payload = {
        business_id: business.id,
        title: data.title,
        description: data.description || null,
        property_type: data.property_type,
        listing_type: data.listing_type,
        status: data.status,
        street_address: data.street_address || null,
        city: data.city || null,
        state: data.state || null,
        zip: data.zip || null,
        price: data.price || null,
        bedrooms: data.bedrooms || null,
        bathrooms: data.bathrooms || null,
        area_sqft: data.area_sqft || null,
        parking: data.parking || null,
        year_built: data.year_built || null,
        virtual_tour_url: data.virtual_tour_url || null,
        features: selectedFeatures,
        photos: photos,
        agent_id: data.agent_id || null,
        is_active: data.is_active,
        is_featured: data.is_featured,
      }

      const query = listing
        ? supabase.from('listings').update(payload).eq('id', listing.id).eq('business_id', business.id)
        : supabase.from('listings').insert(payload)
      const saved = requireWrittenRow<Listing>(await query.select('*').maybeSingle(),
        'Could not confirm the listing save. Refresh the list before retrying.')

      onSaved(saved)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not confirm the listing save.')
    } finally {
      submitPending.current = false
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && !submitPending.current && !uploadPending.current && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg p-4 sm:max-w-2xl sm:p-6"
        onOpenAutoFocus={(event) => {
          if (focusPhotos) {
            event.preventDefault()
            photoButtonRef.current?.focus()
          }
        }}
        onCloseAutoFocus={(event) => {
          if (returnFocus?.isConnected) {
            event.preventDefault()
            returnFocus.focus()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{listing ? 'Edit Listing' : 'New Listing'}</DialogTitle>
        </DialogHeader>
            <form onSubmit={(event) => {
              if (uploadPending.current) {
                event.preventDefault()
                return
              }
              void handleSubmit(onSubmit)(event)
            }} className="space-y-5">
              <div>
                <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                  Property Photos
                </label>
                <div
                  className={`relative rounded-lg border border-dashed transition-colors ${
                    dragOver ? 'border-[var(--teal-400)] bg-[var(--teal-50)]' : 'hover:border-[var(--teal-400)]'
                  }`}
                  style={{ borderColor: dragOver ? undefined : 'hsl(var(--divider))' }}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => { e.preventDefault(); setDragOver(false); handlePhotoUpload(e.dataTransfer.files) }}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => { handlePhotoUpload(e.target.files); e.target.value = '' }}
                  />
                  <div className="flex flex-col items-center justify-center py-6">
                    {uploading ? (
                      <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--teal-500)' }} />
                    ) : (
                      <>
                        <Button ref={photoButtonRef} type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
                          <Upload />Choose photos
                        </Button>
                        <p className="mt-2 text-xs text-muted-foreground">Or drop photos here</p>
                      </>
                    )}
                  </div>
                </div>
                {photos.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-3">
                    {photos.map((url, i) => (
                      <div key={i} className="relative group w-20 h-16 rounded-lg overflow-hidden border" style={{ borderColor: 'hsl(var(--divider))' }}>
                        <img src={url} alt="" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          aria-label={`Remove photo ${i + 1}`}
                          onClick={() => removePhoto(i)}
                          className="absolute right-1 top-1 grid size-6 place-items-center rounded bg-black/65 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <X className="w-4 h-4 text-white" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                  Listing Title *
                </label>
                <input {...register('title')} placeholder="e.g. 6 Bedrooms - Premium Villa" className="input-field" />
                {errors.title && <p className="text-[11px] text-red-500 mt-1">{errors.title.message}</p>}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                    Property Type *
                  </label>
                  <select {...register('property_type')} className="input-field">
                    {PROPERTY_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>{t.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                    Listing Type *
                  </label>
                  <select {...register('listing_type')} className="input-field">
                    {LISTING_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>{t.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                  Street Address
                </label>
                <input {...register('street_address')} placeholder="e.g. Marine Engineer Office" className="input-field" />
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                    City *
                  </label>
                  <input {...register('city')} placeholder="City" className="input-field" />
                </div>
                <div>
                  <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                    State *
                  </label>
                  <input {...register('state')} placeholder="State" className="input-field" />
                </div>
                <div>
                  <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                    ZIP
                  </label>
                  <input {...register('zip')} placeholder="ZIP" className="input-field" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                    Price ($)
                  </label>
                  <input {...register('price')} type="number" placeholder="0" className="input-field" />
                </div>
                <div>
                  <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                    Status
                  </label>
                  <select {...register('status')} className="input-field">
                    {LISTING_STATUSES.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-4">
                <div>
                  <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                    Bedrooms
                  </label>
                  <input {...register('bedrooms')} type="number" placeholder="0" className="input-field" />
                </div>
                <div>
                  <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                    Bathrooms
                  </label>
                  <input {...register('bathrooms')} type="number" placeholder="0" className="input-field" />
                </div>
                <div>
                  <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                    Area (sqft)
                  </label>
                  <input {...register('area_sqft')} type="number" placeholder="0" className="input-field" />
                </div>
                <div>
                  <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                    Parking
                  </label>
                  <input {...register('parking')} type="number" placeholder="0" className="input-field" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                    Year Built
                  </label>
                  <input {...register('year_built')} type="number" placeholder="e.g. 2020" className="input-field" />
                </div>
                <div>
                  <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                    Virtual Tour URL
                  </label>
                  <input {...register('virtual_tour_url')} placeholder="https://..." className="input-field" />
                </div>
              </div>

              <div>
                <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                  Description
                </label>
                <textarea
                  {...register('description')}
                  rows={3}
                  placeholder="Describe the property..."
                  className="input-field resize-none"
                />
              </div>

              <div>
                <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                  Features & Amenities
                </label>
                <div className="flex flex-wrap gap-2 mb-3">
                  {AVAILABLE_FEATURES.map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => selectedFeatures.includes(f) ? removeFeature(f) : addFeature(f)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-medium border transition-all ${
                        selectedFeatures.includes(f)
                          ? 'bg-[var(--teal-50)] border-[var(--teal-300)] text-[var(--teal-700)]'
                          : 'bg-white border-gray-200 text-gray-500 hover:border-gray-300'
                      }`}
                    >
                      {selectedFeatures.includes(f) && <span className="mr-1">&#10003;</span>}
                      {f}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    className="flex-1 text-[12px] px-3 py-2 rounded-lg border outline-none"
                    style={{ borderColor: 'hsl(var(--divider))' }}
                    placeholder="Add custom feature..."
                    value={customFeature}
                    onChange={(e) => setCustomFeature(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addCustomFeature())}
                  />
                  <button type="button" onClick={addCustomFeature} className="btn-secondary text-[12px]">
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>
                {selectedFeatures.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {selectedFeatures.map((f) => (
                      <span key={f} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-[var(--teal-50)] text-[var(--teal-700)]">
                        {f}
                        <button type="button" onClick={() => removeFeature(f)} className="hover:text-red-500">&times;</button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                  Property-Specific AI Agent
                </label>
                <select {...register('agent_id')} className="input-field">
                  <option value="">None</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
                <p className="text-[10px] mt-1" style={{ color: 'var(--text-4)' }}>
                  Assign a dedicated AI agent that knows specifically about this listing.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" {...register('is_active')} className="w-4 h-4 rounded border-gray-300 accent-[var(--teal-600)]" />
                  <span className="text-[12px] font-medium" style={{ color: 'var(--text-2)' }}>Active</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" {...register('is_featured')} className="w-4 h-4 rounded border-gray-300 accent-[var(--teal-600)]" />
                  <span className="text-[12px] font-medium" style={{ color: 'var(--text-2)' }}>Featured listing</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t" style={{ borderColor: 'hsl(var(--divider))' }}>
                <Button type="button" variant="outline" onClick={onClose} disabled={submitting || uploading}>
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting || uploading}>
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : listing ? 'Save Changes' : 'Create Listing'}
                </Button>
              </div>
            </form>
      </DialogContent>
    </Dialog>
  )
}
