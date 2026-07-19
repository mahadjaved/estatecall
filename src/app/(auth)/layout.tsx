export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen gradient-mesh flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-gradient-teal">AI Real Estate Agent</h1>
          <p className="text-sm mt-2" style={{ color: 'var(--text-3)' }}>
            AI-powered calling agents for real estate
          </p>
        </div>
        <div className="card-surface p-8">{children}</div>
      </div>
    </div>
  )
}
