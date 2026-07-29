import type { Metadata } from 'next'
import '../styles/globals.css'
import { ThemeProvider } from '@/components/theme-provider'
import { AccentBootScript } from '@/components/accent-boot-script'

export const metadata: Metadata = {
  title: 'Real Estate Dashboard',
  description: 'AI-powered calling agent for real estate',
}

/**
 * Dashboard Inter + every website-builder face (and paired editorial serifs).
 * Loaded via stylesheet links so fonts work without a build-time network
 * fetch to fonts.googleapis.com (next/font/google requires that at compile).
 */
const GOOGLE_FONTS_HREF =
  'https://fonts.googleapis.com/css2?' +
  [
    'family=Inter:wght@300;400;500;600;700',
    'family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500',
    'family=Playfair+Display:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500',
    'family=Poppins:wght@300;400;500;600;700',
    'family=Raleway:wght@300;400;500;600;700',
    'family=Montserrat:wght@300;400;500;600;700',
    'family=Lato:wght@300;400;700',
    'family=Roboto:wght@300;400;500;700',
  ].join('&') +
  '&display=swap'

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <AccentBootScript />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href={GOOGLE_FONTS_HREF} rel="stylesheet" />
      </head>
      <body className="font-sans antialiased bg-background text-foreground">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  )
}
