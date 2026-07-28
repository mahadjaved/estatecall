import { Building2, BarChart3, CalendarDays, UsersRound } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'

async function getBrandName(): Promise<string> {
  try {
    const supabase = await createClient()
    if (!supabase) return 'Dashboard'
    const { data } = await supabase
      .from('businesses')
      .select('brand_name, name')
      .limit(1)
      .maybeSingle()
    return data?.brand_name || data?.name || 'Dashboard'
  } catch {
    return 'Dashboard'
  }
}

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const brandName = await getBrandName()

  return (
    <main className="min-h-screen bg-[#f6f8fa] p-3 sm:p-5 lg:p-7">
      <div className="mx-auto grid min-h-[calc(100vh-1.5rem)] max-w-[1440px] overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-[0_24px_80px_rgba(15,23,42,0.10)] lg:grid-cols-[1.05fr_0.95fr] lg:min-h-[calc(100vh-3.5rem)]">
        <section className="relative hidden overflow-hidden bg-[#102b2d] px-10 py-11 text-white lg:flex lg:flex-col xl:px-16">
          <div className="absolute -left-20 top-24 h-72 w-72 rounded-full bg-teal-400/15 blur-3xl" />
          <div className="absolute -bottom-24 right-0 h-80 w-80 rounded-full bg-emerald-300/10 blur-3xl" />
          <div className="relative flex items-center gap-3 text-sm font-semibold tracking-tight">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-300 text-[#102b2d] shadow-lg shadow-teal-950/20"><Building2 className="h-5 w-5" /></span>
            {brandName}
          </div>
          <div className="relative my-auto max-w-xl py-16">
            <p className="mb-5 text-xs font-semibold uppercase tracking-[0.22em] text-teal-200">Operations, in one place</p>
            <h1 className="text-4xl font-semibold leading-[1.12] tracking-tight xl:text-5xl">The command center for your real estate business.</h1>
            <p className="mt-6 max-w-md text-base leading-7 text-slate-300">Keep your team, listings, leads and appointments moving together with a dashboard built for the work behind every great client experience.</p>
            <div className="mt-11 grid grid-cols-3 gap-3">
              {[{ icon: UsersRound, label: 'Leads' }, { icon: CalendarDays, label: 'Schedule' }, { icon: BarChart3, label: 'Insights' }].map(({ icon: Icon, label }) => (
                <div key={label} className="rounded-2xl border border-white/10 bg-white/[0.07] p-4 backdrop-blur-sm">
                  <Icon className="h-5 w-5 text-teal-200" strokeWidth={1.75} />
                  <p className="mt-5 text-xs font-medium text-slate-200">{label}</p>
                </div>
              ))}
            </div>
          </div>
          <p className="relative text-xs text-slate-400">© {new Date().getFullYear()} {brandName}. Built for better business days.</p>
        </section>

        <section className="flex min-h-[calc(100vh-1.5rem)] items-center justify-center px-6 py-12 sm:px-12 lg:min-h-0 lg:px-16 xl:px-24">
          <div className="w-full max-w-[390px]">
            <div className="mb-12 flex items-center gap-3 lg:hidden">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#102b2d] text-teal-200"><Building2 className="h-5 w-5" /></span>
              <span className="font-semibold tracking-tight text-slate-900">{brandName}</span>
            </div>
            {children}
          </div>
        </section>
      </div>
    </main>
  )
}
