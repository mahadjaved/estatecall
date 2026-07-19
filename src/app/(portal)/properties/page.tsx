export default function PropertiesPage() {
  const properties = [
    { id: 1, address: '123 Oak Street', price: '$450,000', beds: 3, baths: 2, sqft: '1,850', type: 'Single Family' },
    { id: 2, address: '456 Maple Ave', price: '$325,000', beds: 2, baths: 2, sqft: '1,200', type: 'Condo' },
    { id: 3, address: '789 Pine Road', price: '$675,000', beds: 4, baths: 3, sqft: '2,400', type: 'Single Family' },
    { id: 4, address: '321 Cedar Lane', price: '$289,000', beds: 2, baths: 1, sqft: '950', type: 'Townhouse' },
    { id: 5, address: '654 Birch Blvd', price: '$520,000', beds: 3, baths: 2, sqft: '1,900', type: 'Single Family' },
    { id: 6, address: '987 Elm Court', price: '$410,000', beds: 3, baths: 2, sqft: '1,600', type: 'Townhouse' },
  ]

  return (
    <div className="animate-fade-in py-10 px-4">
      <div className="max-w-6xl mx-auto">
        <h1 className="text-2xl font-bold mb-2" style={{ color: 'var(--text-1)' }}>Properties</h1>
        <p className="text-[14px] mb-8" style={{ color: 'var(--text-3)' }}>Browse our available listings</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {properties.map((prop) => (
            <div key={prop.id} className="card-surface overflow-hidden group cursor-pointer">
              <div className="h-44 flex items-center justify-center" style={{ background: 'var(--teal-50)' }}>
                <svg className="w-12 h-12" style={{ color: 'var(--teal-300)' }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M2.25 12l8.954-8.955a1.126 1.126 0 011.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" />
                </svg>
              </div>
              <div className="p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[15px] font-bold" style={{ color: 'var(--teal-700)' }}>{prop.price}</span>
                  <span className="badge bg-[var(--teal-50)] text-[var(--teal-700)] border-[var(--teal-200)]">{prop.type}</span>
                </div>
                <p className="text-[13px] font-medium mb-2" style={{ color: 'var(--text-1)' }}>{prop.address}</p>
                <div className="flex items-center gap-3 text-[12px]" style={{ color: 'var(--text-3)' }}>
                  <span>{prop.beds} beds</span>
                  <span>{prop.baths} baths</span>
                  <span>{prop.sqft} sqft</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
