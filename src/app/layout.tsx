import type { Metadata } from 'next'
import '../styles/globals.css'
import { ThemeProvider } from '@/components/theme-provider'
import { AccentBootScript } from '@/components/accent-boot-script'
import { AccentPersistence } from '@/components/accent-persistence'
import { FontBootScript } from '@/components/font-boot-script'
import { CompactModeBootScript } from '@/components/compact-mode-boot-script'
import { DockModeBootScript } from '@/components/dock-mode-boot-script'
import { ViewportDesktopFix } from '@/components/viewport-desktop-fix'
import { Toaster } from '@/components/ui/sonner'

export const metadata: Metadata = {
  title: 'Real Estate Dashboard',
  description: 'AI-powered calling agent for real estate',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap"
        />
        {/* Geist is offered alongside Inter in Settings → Appearance. Both are
            requested up front so switching between them is instant rather than
            showing a flash of fallback text on first selection. */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Geist:wght@300..800&display=swap"
        />
        <AccentBootScript />
        <FontBootScript />
        <CompactModeBootScript />
        <DockModeBootScript />
      </head>
      <body className="font-sans antialiased bg-background text-foreground">
        <ThemeProvider>
          <ViewportDesktopFix />
          {/* Re-applies the accent if a theme switch clears it. */}
          <AccentPersistence />
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  )
}
