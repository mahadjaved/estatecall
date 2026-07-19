import Link from 'next/link'

export default function PortalHome() {
  return (
    <div className="animate-fade-in">
      <section className="py-20 px-4 text-center gradient-mesh">
        <div className="max-w-3xl mx-auto">
          <h1 className="text-4xl md:text-5xl font-bold mb-4 text-gradient-hero">
            AI-Powered Real Estate Services
          </h1>
          <p className="text-[16px] mb-8 max-w-xl mx-auto" style={{ color: 'var(--text-3)' }}>
            Experience the future of real estate with our intelligent AI calling agents.
            Available 24/7 to help you find your dream property.
          </p>
          <div className="flex items-center justify-center gap-3">
            <Link href="/book" className="btn-primary px-6 py-2.5 text-[14px]">
              Schedule a Call
            </Link>
            <Link href="/properties" className="btn-secondary px-6 py-2.5 text-[14px]">
              Browse Properties
            </Link>
          </div>
        </div>
      </section>

      <section className="py-16 px-4">
        <div className="max-w-6xl mx-auto">
          <h2 className="text-2xl font-bold text-center mb-10" style={{ color: 'var(--text-1)' }}>
            Why Choose Us
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              { title: '24/7 AI Agent', desc: 'Our AI calling agent is always available to answer your questions and schedule viewings.' },
              { title: 'Instant Response', desc: 'Get immediate assistance without waiting in queues or playing phone tag.' },
              { title: 'Expert Knowledge', desc: 'Our AI is trained on local market data to provide accurate property insights.' },
            ].map((item) => (
              <div key={item.title} className="card-surface p-6 text-center">
                <h3 className="text-[15px] font-semibold mb-2" style={{ color: 'var(--text-1)' }}>{item.title}</h3>
                <p className="text-[13px]" style={{ color: 'var(--text-3)' }}>{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
