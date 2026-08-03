/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
      },
    ],
  },
  async redirects() {
    return [
      // The dashboard moved to /admin; keep old links and bookmarks working.
      { source: '/dashboard', destination: '/admin', permanent: false },
      { source: '/dashboard/:path*', destination: '/admin/:path*', permanent: false },
      // The public website now lives directly on the domain.
      { source: '/sites/:slug', destination: '/', permanent: true },
      { source: '/sites/:slug/listings', destination: '/listings', permanent: true },
      { source: '/sites/:slug/listings/:id', destination: '/listings/:id', permanent: true },
      { source: '/sites/:slug/chat', destination: '/chat', permanent: true },
      { source: '/sites/:slug/portal/:path*', destination: '/portal', permanent: true },
      { source: '/sites/:slug/portal', destination: '/portal', permanent: true },
    ];
  },
  async rewrites() {
    return [
      // Backwards compatibility: the previous webhook path (and its trailing
      // slash variant) still forwards to the new endpoint, so an already
      // configured Meta callback URL keeps working after this upgrade.
      { source: '/api/whatsapp', destination: '/api/whatsapp/webhook' },
      { source: '/api/whatsapp/', destination: '/api/whatsapp/webhook' },
      { source: '/widget.js', destination: '/api/widget-script' },
    ];
  },
  async headers() {
    return [
      {
        // Security headers on every page/route
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), geolocation=()' },
        ],
      },
      {
        // The embeddable widget iframes these pages from *external* customer
        // sites, so the blanket X-Frame-Options: SAMEORIGIN above must be
        // relaxed for exactly these routes. Next.js merges matching header
        // rules and the last rule wins for the same key, so these overrides
        // take effect while /admin and everything else stays SAMEORIGIN.
        // CSP frame-ancestors * is the modern equivalent; X-Frame-Options
        // ALLOWALL covers browsers that only understand the legacy header.
        source: '/chat',
        headers: [
          { key: 'X-Frame-Options', value: 'ALLOWALL' },
          { key: 'Content-Security-Policy', value: "frame-ancestors *" },
        ],
      },
      {
        source: '/widget-demo',
        headers: [
          { key: 'X-Frame-Options', value: 'ALLOWALL' },
          { key: 'Content-Security-Policy', value: "frame-ancestors *" },
        ],
      },
      {
        // widget.js is embedded on external customer sites — must allow any origin
        source: '/widget.js',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Content-Type', value: 'application/javascript' },
        ],
      },
      {
        // Public widget API routes — called from embedded widget on any domain
        source: '/api/widget/:path*',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Access-Control-Allow-Methods', value: 'GET, POST, OPTIONS' },
          { key: 'Access-Control-Allow-Headers', value: 'Content-Type' },
        ],
      },
      {
        // Realtime routes — called from embedded widget on any domain
        source: '/api/realtime/:path*',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Access-Control-Allow-Methods', value: 'POST, OPTIONS' },
          { key: 'Access-Control-Allow-Headers', value: 'Content-Type' },
        ],
      },
      {
        // Appointment confirm — called from embedded widget
        source: '/api/appointments/confirm',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Access-Control-Allow-Methods', value: 'POST, OPTIONS' },
          { key: 'Access-Control-Allow-Headers', value: 'Content-Type' },
        ],
      },
    ];
  },
};

export default nextConfig;
