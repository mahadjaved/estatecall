'use client'

import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { appointmentSchema, type AppointmentFormData } from '@/validations'
import { Calendar, CheckCircle } from 'lucide-react'

export default function BookPage() {
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<AppointmentFormData>({
    resolver: zodResolver(appointmentSchema),
  })

  async function onSubmit(data: AppointmentFormData) {
    setLoading(true)
    setError(null)

    try {
      const res = await fetch('/api/widget/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lead_name: data.lead_name,
          lead_email: data.lead_email || null,
          lead_phone: data.lead_phone || null,
          preferred_time: data.scheduled_at,
          notes: data.notes || null,
          business_id: null,
        }),
      })

      if (!res.ok) throw new Error('Failed to book appointment')
      setSubmitted(true)
    } catch {
      setError('Something went wrong. Please try again.')
    }
    setLoading(false)
  }

  if (submitted) {
    return (
      <div className="animate-fade-in py-20 px-4 text-center">
        <CheckCircle size={48} className="mx-auto mb-4" style={{ color: 'var(--teal-500)' }} />
        <h2 className="text-xl font-bold mb-2" style={{ color: 'var(--text-1)' }}>Appointment Requested!</h2>
        <p className="text-[14px]" style={{ color: 'var(--text-3)' }}>
          We&apos;ll get back to you shortly to confirm your appointment.
        </p>
      </div>
    )
  }

  return (
    <div className="animate-fade-in py-10 px-4">
      <div className="max-w-lg mx-auto">
        <div className="text-center mb-8">
          <Calendar size={32} className="mx-auto mb-3" style={{ color: 'var(--teal-500)' }} />
          <h1 className="text-2xl font-bold" style={{ color: 'var(--text-1)' }}>Book an Appointment</h1>
          <p className="text-[14px] mt-1" style={{ color: 'var(--text-3)' }}>Schedule a call with our AI agent</p>
        </div>

        <div className="card-surface p-6">
          {error && (
            <div className="mb-4 p-3 rounded-lg text-sm bg-red-50 text-red-700 border border-red-200">{error}</div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div>
              <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-2)' }}>Your Name *</label>
              <input className="input-field" placeholder="John Smith" {...register('lead_name')} />
              {errors.lead_name && <p className="text-[11px] mt-1 text-red-500">{errors.lead_name.message}</p>}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-2)' }}>Email</label>
                <input className="input-field" type="email" placeholder="john@example.com" {...register('lead_email')} />
              </div>
              <div>
                <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-2)' }}>Phone</label>
                <input className="input-field" placeholder="(555) 123-4567" {...register('lead_phone')} />
              </div>
            </div>

            <div>
              <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-2)' }}>Preferred Date & Time *</label>
              <input className="input-field" type="datetime-local" {...register('scheduled_at')} />
              {errors.scheduled_at && <p className="text-[11px] mt-1 text-red-500">{errors.scheduled_at.message}</p>}
            </div>

            <div>
              <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-2)' }}>Notes</label>
              <textarea className="input-field min-h-[80px] resize-y" placeholder="Tell us what you're looking for..." {...register('notes')} />
            </div>

            <button type="submit" disabled={loading} className="btn-primary w-full py-2.5">
              {loading ? 'Booking...' : 'Book Appointment'}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
