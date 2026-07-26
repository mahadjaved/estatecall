export default function SiteNotFound() {
  return (
    <div className="nf-root">
      <style
        dangerouslySetInnerHTML={{
          __html: `.nf-root { min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 24px; text-align: center; background: #FAFAF8; }
          .nf-btn { margin-top: 40px; display: inline-flex; align-items: center; gap: 8px; padding: 14px 28px; font-size: 11px; font-weight: 500; letter-spacing: 0.18em; text-transform: uppercase; background: #1C1B19; color: #FAFAF8; border-radius: 2px; text-decoration: none; transition: background .3s ease; }
          .nf-btn:hover { background: #9A7B4F; }`,
        }}
      />
      <p style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '11px', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.3em', color: '#9A7B4F' }}>
        <span aria-hidden style={{ display: 'inline-block', height: '1px', width: '40px', background: '#9A7B4F', opacity: 0.6 }} />
        404
        <span aria-hidden style={{ display: 'inline-block', height: '1px', width: '40px', background: '#9A7B4F', opacity: 0.6 }} />
      </p>
      <h1 style={{ marginTop: '24px', fontSize: 'clamp(40px, 7vw, 56px)', fontWeight: 500, lineHeight: 1.1, fontFamily: "'Cormorant Garamond', 'Playfair Display', serif", color: '#1C1B19' }}>
        This page has moved on
      </h1>
      <p style={{ marginTop: '16px', maxWidth: '380px', fontSize: '14px', lineHeight: 1.8, color: '#6B675F' }}>
        The address you followed no longer exists. Perhaps it has found a new owner.
      </p>
      <a href="/" className="nf-btn">
        Return home
      </a>
    </div>
  )
}
