"use client"

import * as React from "react"
import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes"

/** The assistant's `set_display_preference` effect lands here (section 5.4). */
export const THEME_PREFERENCE_EVENT = "estatecall:theme-preference"

function ThemePreferenceBridge() {
  const { setTheme } = useTheme()

  React.useEffect(() => {
    const onPreference = (event: Event) => {
      const value = (event as CustomEvent<string>).detail
      if (value === "light" || value === "dark") setTheme(value)
    }
    window.addEventListener(THEME_PREFERENCE_EVENT, onPreference)
    return () => window.removeEventListener(THEME_PREFERENCE_EVENT, onPreference)
  }, [setTheme])

  return null
}

export function ThemeProvider({
  children,
  ...props
}: React.ComponentProps<typeof NextThemesProvider>) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="light"
      enableSystem={false}
      themes={["light", "dark"]}
      storageKey="estatecall-theme"
      disableTransitionOnChange
      {...props}
    >
      <ThemePreferenceBridge />
      {children}
    </NextThemesProvider>
  )
}
