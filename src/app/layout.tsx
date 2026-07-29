import type { Metadata } from 'next'
import '../styles/globals.css'
import { ThemeProvider } from '@/components/theme-provider'
import { AccentBootScript } from '@/components/accent-boot-script'

export const metadata: Metadata = {
  title: 'Real Estate Dashboard',
  description: 'AI-powered calling agent for real estate',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Google Fonts — the Tailwind `font-sans` stack starts with Inter, but
            the face was never actually loaded, so every surface silently fell
            back to system-ui. Preconnect first so the stylesheet + font files
            are fetched on an already-warm connection. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap"
        />
        <AccentBootScript />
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
