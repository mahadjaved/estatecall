'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { PLANS } from '@/constants'
import { CreditCard, Check } from 'lucide-react'

export default function BillingPage() {
  const [planName, setPlanName] = useState('free')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function fetchPlan() {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { setLoading(false); return }

      const { data } = await supabase
        .from('subscriptions')
        .select('plan_name')
        .eq('user_id', user.id)
        .limit(1)
        .single()

      if (data) setPlanName(data.plan_name)
      setLoading(false)
    }
    fetchPlan()
  }, [])

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((i) => <div key={i} className="waveform-bar h-6" />)}
        </div>
      </div>
    )
  }

  return (
    <div className="animate-fade-in space-y-6">
      <div>
        <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>Billing</h1>
        <p className="text-[13px] mt-1" style={{ color: 'var(--text-3)' }}>Manage your subscription plan</p>
      </div>

      <div className="card-surface p-5">
        <div className="flex items-center gap-2 mb-1">
          <CreditCard size={18} style={{ color: 'var(--teal-600)' }} />
          <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>Current Plan</h2>
        </div>
        <p className="text-[13px] mb-4" style={{ color: 'var(--text-3)' }}>
          You are on the <strong className="capitalize">{planName}</strong> plan
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(Object.entries(PLANS) as [string, typeof PLANS.free][]).map(([key, plan]) => (
          <div
            key={key}
            className={`card-surface p-5 ${planName === key ? 'ring-2 ring-[var(--teal-500)]' : ''}`}
          >
            <h3 className="text-[15px] font-bold mb-1" style={{ color: 'var(--text-1)' }}>{plan.name}</h3>
            <p className="text-2xl font-bold mb-4" style={{ color: 'var(--teal-600)' }}>
              ${plan.price}<span className="text-[12px] font-normal" style={{ color: 'var(--text-3)' }}>/mo</span>
            </p>
            <ul className="space-y-2">
              {plan.features.map((f) => (
                <li key={f} className="flex items-start gap-2 text-[12px]" style={{ color: 'var(--text-2)' }}>
                  <Check size={14} className="mt-0.5 flex-shrink-0" style={{ color: 'var(--teal-500)' }} />
                  {f}
                </li>
              ))}
            </ul>
            <button
              className={`w-full mt-5 text-[13px] py-2 rounded-lg font-medium transition-all ${
                planName === key
                  ? 'bg-gray-100 text-gray-500 cursor-default'
                  : 'btn-primary'
              }`}
              disabled={planName === key}
            >
              {planName === key ? 'Current Plan' : 'Upgrade'}
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
