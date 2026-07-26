import Link from 'next/link'

/**
 * Product landing page.
 *
 * Shown at "/" only when no builder website has been promoted to be the
 * platform homepage (Dashboard -> Website -> "Use as homepage").
 */
export default function PlatformLanding({ signedIn }: { signedIn: boolean }) {
  const user = signedIn

  return (
    <div className="min-h-screen" style={{ background: '#f8faf8' }}>
      <header className="flex items-center justify-between px-8 py-4" style={{ background: 'transparent' }}>
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: '#1a3a2a' }}>
            <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
            </svg>
          </div>
          <span className="text-[17px] font-bold tracking-tight" style={{ color: '#1a1a1a' }}>EstateCall <span className="font-normal" style={{ color: '#888' }}>AI</span></span>
        </div>
        <nav className="hidden md:flex items-center gap-8">
          {['Features', 'How It Works', 'Pricing', 'Demo'].map((item) => (
            <a key={item} href={`#${item.toLowerCase().replace(/\s+/g, '-')}`} className="text-[13px] font-medium hover:opacity-70 transition-opacity" style={{ color: '#555' }}>
              {item}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-3">
          {user ? (
            <Link href="/admin" className="text-[13px] font-semibold px-5 py-2.5 rounded-full text-white transition-all hover:shadow-lg" style={{ background: '#1a3a2a' }}>
              Dashboard
            </Link>
          ) : (
            <>
              <Link href="/login" className="text-[13px] font-medium px-4 py-2 rounded-lg transition-colors hover:bg-gray-100" style={{ color: '#333' }}>
                Sign In
              </Link>
              <Link href="/signup" className="text-[13px] font-semibold px-5 py-2.5 rounded-full text-white transition-all hover:shadow-lg" style={{ background: '#1a3a2a' }}>
                Get Started
              </Link>
            </>
          )}
        </div>
      </header>

      <main>
        <section className="px-8 pt-16 pb-20 lg:pt-20 lg:pb-28">
          <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
            <div>
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-[11px] font-semibold mb-8 border" style={{ background: '#fff', color: '#1a3a2a', borderColor: '#e0e0e0' }}>
                <span className="w-2 h-2 rounded-full" style={{ background: '#16a34a' }} />
                Powered by Google Gemini AI
              </div>
              <h1 className="text-5xl lg:text-6xl font-bold leading-[1.1] mb-6 tracking-tight" style={{ color: '#1a1a1a' }}>
                Your Real Estate<br />
                Agency Never<br />
                <span style={{ color: '#1a3a2a' }}>Misses a Call.</span>
              </h1>
              <p className="text-[16px] leading-relaxed mb-10 max-w-lg" style={{ color: '#666' }}>
                AI answers every inquiry, qualifies leads, and books property viewings &mdash; 24 hours a day, 7 days a week. No extra staff required.
              </p>
              <div className="flex items-center gap-4 mb-12">
                <Link href="/signup" className="inline-flex items-center gap-2 px-6 py-3 rounded-full text-[14px] font-semibold text-white transition-all hover:shadow-xl" style={{ background: '#1a3a2a' }}>
                  Start Free &mdash; No Card Needed
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
                </Link>
                <Link href="/demo" className="inline-flex items-center gap-2 px-6 py-3 rounded-full text-[14px] font-semibold transition-all border-2" style={{ color: '#1a3a2a', borderColor: '#1a3a2a', background: '#fff' }}>
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20"><path d="M6.3 2.841A1.5 1.5 0 004 4.11V15.89a1.5 1.5 0 002.3 1.269l9.344-5.89a1.5 1.5 0 000-2.538L6.3 2.84z" /></svg>
                  See It Live
                </Link>
              </div>
              <div className="flex items-center gap-4">
                <div className="flex items-center">
                  {['SM', 'JL', 'MR', 'DC'].map((initials, i) => (
                    <div key={i} className="w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-bold text-white border-2 border-white" style={{ background: ['#2d5a3d', '#3b5998', '#8b5e3c', '#4a6741'][i], marginLeft: i > 0 ? '-8px' : '0' }}>
                      {initials}
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <svg key={i} className="w-3.5 h-3.5" style={{ color: '#f59e0b' }} fill="currentColor" viewBox="0 0 20 20">
                      <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                    </svg>
                  ))}
                </div>
                <span className="text-[12px]" style={{ color: '#888' }}>Trusted by 200+ real estate agencies</span>
                <span className="text-[12px] flex items-center gap-1" style={{ color: '#888' }}>
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
                  SOC 2 Certified
                </span>
              </div>
            </div>

            <div className="relative">
              <div className="rounded-2xl overflow-hidden shadow-2xl" style={{ aspectRatio: '4/3' }}>
                <div className="w-full h-full" style={{ background: 'linear-gradient(135deg, #2d5a3d 0%, #1a3a2a 50%, #0f2419 100%)' }}>
                  <div className="w-full h-full flex items-center justify-center">
                    <svg className="w-24 h-24 text-white/15" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M2.25 12l8.954-8.955a1.126 1.126 0 011.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" />
                    </svg>
                  </div>
                </div>
              </div>
              <div className="absolute -top-6 -right-6 rounded-2xl p-5 shadow-2xl" style={{ background: '#fff', minWidth: '200px' }}>
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-8 h-8 rounded-full flex items-center justify-center" style={{ background: '#1a3a2a' }}>
                    <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                    </svg>
                  </div>
                  <div>
                    <div className="text-[13px] font-bold" style={{ color: '#1a1a1a' }}>AI Answering Now</div>
                    <div className="text-[10px]" style={{ color: '#888' }}>3 bed Riverside Ave inquiry</div>
                  </div>
                </div>
                <div className="border-t pt-3 mt-1" style={{ borderColor: '#f0f0f0' }}>
                  <div className="text-[14px] font-bold mb-0.5" style={{ color: '#1a1a1a' }}>12 Riverside Avenue</div>
                  <div className="text-[11px] flex items-center gap-1 mb-2" style={{ color: '#888' }}>
                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
                    Austin, TX 78701
                  </div>
                  <div className="flex gap-2 mb-3">
                    {['4 Beds', '3 Baths', '2,400 sqft'].map((f) => (
                      <span key={f} className="text-[10px] font-medium px-2 py-1 rounded" style={{ background: '#f0f5f1', color: '#1a3a2a' }}>{f}</span>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px]" style={{ color: '#16a34a' }}>
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                    Viewing Confirmed &middot; Tomorrow 10:00 AM &middot; Sarah K.
                  </div>
                </div>
              </div>
              <div className="absolute -bottom-6 -left-6 rounded-2xl p-5 shadow-2xl" style={{ background: '#fff', minWidth: '180px' }}>
                <div className="text-[10px] font-bold uppercase tracking-wider mb-3" style={{ color: '#888' }}>This Month</div>
                <div className="space-y-2">
                  {[
                    { label: 'Calls Answered', value: '127', color: '#1a3a2a' },
                    { label: 'Viewings Booked', value: '38', color: '#16a34a' },
                    { label: 'Leads Captured', value: '64', color: '#4f46e5' },
                  ].map((stat) => (
                    <div key={stat.label} className="flex items-center justify-between">
                      <span className="text-[12px]" style={{ color: '#666' }}>{stat.label}</span>
                      <span className="text-[14px] font-bold" style={{ color: stat.color }}>{stat.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="features" className="py-20 px-8" style={{ background: '#fff' }}>
          <div className="max-w-6xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: '#1a3a2a' }}>Features</p>
            <h2 className="text-3xl font-bold mb-4" style={{ color: '#1a1a1a' }}>Everything you need to scale</h2>
            <p className="text-[15px] mb-12 max-w-lg mx-auto" style={{ color: '#888' }}>From AI chat to lead tracking, we have built the complete toolkit for modern real estate agencies.</p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                { title: 'AI Chat Agents', desc: 'Intelligent chat agents that handle inquiries 24/7, answer questions about properties, and schedule appointments automatically.', icon: 'M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z' },
                { title: 'Lead Management', desc: 'Capture and qualify leads from every interaction. Track their journey from first contact to closed deal with our CRM.', icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z' },
                { title: 'Smart Scheduling', desc: 'Automated appointment booking that syncs with your calendar and sends confirmations instantly via email or SMS.', icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z' },
              ].map((item) => (
                <div key={item.title} className="text-left p-6 rounded-xl transition-all hover:shadow-lg" style={{ background: '#faf9f7' }}>
                  <div className="w-10 h-10 rounded-lg flex items-center justify-center mb-4" style={{ background: '#e8f5e9' }}>
                    <svg className="w-5 h-5" style={{ color: '#1a3a2a' }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d={item.icon} />
                    </svg>
                  </div>
                  <h3 className="text-[15px] font-bold mb-2" style={{ color: '#1a1a1a' }}>{item.title}</h3>
                  <p className="text-[13px] leading-relaxed" style={{ color: '#666' }}>{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="how-it-works" className="py-20 px-8" style={{ background: '#faf9f7' }}>
          <div className="max-w-6xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: '#1a3a2a' }}>How It Works</p>
            <h2 className="text-3xl font-bold mb-12" style={{ color: '#1a1a1a' }}>Up and running in minutes</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              {[
                { step: '01', title: 'Connect your listings', desc: 'Add your properties and we automatically sync them to your AI-powered website.' },
                { step: '02', title: 'Configure your AI agent', desc: 'Set your availability, response style, and booking preferences in seconds.' },
                { step: '03', title: 'Go live instantly', desc: 'Your AI handles inquiries, qualifies leads, and books viewings 24/7.' },
              ].map((item) => (
                <div key={item.step} className="text-center">
                  <div className="text-[32px] font-bold mb-3" style={{ color: '#1a3a2a' }}>{item.step}</div>
                  <h3 className="text-[15px] font-bold mb-2" style={{ color: '#1a1a1a' }}>{item.title}</h3>
                  <p className="text-[13px] leading-relaxed max-w-xs mx-auto" style={{ color: '#666' }}>{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="pricing" className="py-20 px-8" style={{ background: '#fff' }}>
          <div className="max-w-6xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: '#1a3a2a' }}>Pricing</p>
            <h2 className="text-3xl font-bold mb-12" style={{ color: '#1a1a1a' }}>Simple, transparent pricing</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-4xl mx-auto">
              {[
                { name: 'Free', price: '$0', period: '/month', desc: 'For agents just getting started', features: ['1 AI Agent', '10 Listings', '50 Chat Messages/mo', 'Basic Scheduling', 'Email Support'], cta: 'Start Free', highlight: false },
                { name: 'Pro', price: '$49', period: '/month', desc: 'For growing agencies', features: ['5 AI Agents', '50 Listings', 'Unlimited Chat', 'Advanced Scheduling', 'Priority Support', 'Custom Branding'], cta: 'Start Pro Trial', highlight: true },
                { name: 'Business', price: '$149', period: '/month', desc: 'For established teams', features: ['Unlimited Agents', 'Unlimited Listings', 'Unlimited Chat', 'Team Management', 'API Access', 'Dedicated Support'], cta: 'Contact Sales', highlight: false },
              ].map((plan) => (
                <div key={plan.name} className="rounded-2xl p-8 text-left transition-all hover:shadow-lg" style={{ background: plan.highlight ? '#1a3a2a' : '#faf9f7', border: plan.highlight ? 'none' : '1px solid #e5e5e5' }}>
                  <div className="text-[13px] font-semibold mb-1" style={{ color: plan.highlight ? '#fff' : '#888' }}>{plan.name}</div>
                  <div className="flex items-baseline gap-1 mb-2">
                    <span className="text-[36px] font-bold" style={{ color: plan.highlight ? '#fff' : '#1a1a1a' }}>{plan.price}</span>
                    <span className="text-[13px]" style={{ color: plan.highlight ? '#ffffffaa' : '#888' }}>{plan.period}</span>
                  </div>
                  <p className="text-[12px] mb-6" style={{ color: plan.highlight ? '#ffffffaa' : '#888' }}>{plan.desc}</p>
                  <ul className="space-y-2.5 mb-8">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-center gap-2 text-[12px]" style={{ color: plan.highlight ? '#fff' : '#555' }}>
                        <svg className="w-4 h-4 shrink-0" style={{ color: plan.highlight ? '#4ade80' : '#16a34a' }} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                        {f}
                      </li>
                    ))}
                  </ul>
                  <Link href="/signup" className="block w-full text-center py-2.5 rounded-lg text-[13px] font-semibold transition-all" style={{ background: plan.highlight ? '#fff' : '#1a3a2a', color: plan.highlight ? '#1a3a2a' : '#fff' }}>
                    {plan.cta}
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="py-16 px-8" style={{ background: '#faf9f7' }}>
          <div className="max-w-6xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: '#1a3a2a' }}>Testimonials</p>
            <h2 className="text-3xl font-bold mb-10" style={{ color: '#1a1a1a' }}>What Our Clients Say</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                { name: 'Sarah Johnson', role: 'Home Buyer', text: 'The AI assistant helped me find my dream home in just 2 days. Incredibly responsive and knowledgeable!' },
                { name: 'Michael Chen', role: 'Property Investor', text: 'Managing 15 properties is easy now. The AI handles tenant inquiries and scheduling seamlessly.' },
                { name: 'Emily Davis', role: 'Real Estate Agent', text: 'This platform has tripled my lead conversion rate. The AI qualifies prospects before I even talk to them.' },
              ].map((review) => (
                <div key={review.name} className="p-6 rounded-xl" style={{ background: '#fff' }}>
                  <div className="flex gap-0.5 mb-3">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <svg key={i} className="w-4 h-4" style={{ color: '#1a3a2a' }} fill="currentColor" viewBox="0 0 20 20">
                        <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                      </svg>
                    ))}
                  </div>
                  <p className="text-[13px] leading-relaxed mb-4" style={{ color: '#555' }}>&ldquo;{review.text}&rdquo;</p>
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full flex items-center justify-center text-[12px] font-bold text-white" style={{ background: '#1a3a2a' }}>
                      {review.name.split(' ').map((n) => n[0]).join('')}
                    </div>
                    <div>
                      <div className="text-[12px] font-semibold" style={{ color: '#1a1a1a' }}>{review.name}</div>
                      <div className="text-[11px]" style={{ color: '#888' }}>{review.role}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="py-20 px-8" style={{ background: '#1a3a2a' }}>
          <div className="max-w-3xl mx-auto text-center">
            <h2 className="text-3xl font-bold mb-4 text-white">Ready to never miss a lead?</h2>
            <p className="text-[15px] mb-8 text-white/70">Join 200+ real estate agencies already using EstateCall AI to grow their business.</p>
            <Link href="/signup" className="inline-flex items-center gap-2 px-6 py-3 rounded-full text-[14px] font-semibold transition-all hover:shadow-xl" style={{ background: '#fff', color: '#1a3a2a' }}>
              Start Free &mdash; No Card Needed
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
            </Link>
          </div>
        </section>
      </main>

      <footer className="py-8 px-8 border-t" style={{ borderColor: '#e5e5e5', background: '#fff' }}>
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded flex items-center justify-center" style={{ background: '#1a3a2a' }}>
              <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
              </svg>
            </div>
            <span className="text-[13px] font-bold" style={{ color: '#1a1a1a' }}>EstateCall AI</span>
          </div>
          <div className="flex items-center gap-6">
            <a href="#" className="text-[12px] hover:opacity-70 transition-opacity" style={{ color: '#888' }}>Privacy</a>
            <a href="#" className="text-[12px] hover:opacity-70 transition-opacity" style={{ color: '#888' }}>Terms</a>
            <a href="#" className="text-[12px] hover:opacity-70 transition-opacity" style={{ color: '#888' }}>Contact</a>
          </div>
          <span className="text-[12px]" style={{ color: '#888' }}>&copy; {new Date().getFullYear()} EstateCall AI</span>
        </div>
      </footer>
    </div>
  )
}
