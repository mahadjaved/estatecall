export default function AdminLoading() {
  return (
    <div role="status" className="space-y-6">
      <span className="sr-only">Loading dashboard</span>
      <div aria-hidden="true" className="space-y-6">
        <div className="h-8 w-48 rounded-md bg-muted" />
        <div className="h-20 rounded-xl border bg-card" />
        <div className="h-48 rounded-xl border bg-card" />
      </div>
    </div>
  )
}
