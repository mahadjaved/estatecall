"use client"

import * as React from "react"
import { Moon, Sun } from "lucide-react"
import { useTheme } from "next-themes"
import { saveDashboardPreference } from '@/components/dashboard-preferences-sync'

export function ModeToggle() {
  const { theme, setTheme, resolvedTheme } = useTheme()
  const [mounted, setMounted] = React.useState(false)

  React.useEffect(() => {
    setMounted(true)
  }, [])

  const toggle = () => {
    // Prefer resolvedTheme (handles "system"); fall back to theme once mounted.
    const current = resolvedTheme ?? theme ?? "light"
    const next = current === "light" ? "dark" : "light"
    setTheme(next)
    saveDashboardPreference({ theme: next })
  }

  return (
    <button
      type="button"
      onClick={toggle}
      className="relative inline-flex items-center justify-center rounded-md w-9 h-9 border border-input bg-background hover:bg-accent hover:text-accent-foreground transition-colors"
      title="Toggle theme"
      aria-label="Toggle theme"
    >
      {/* Avoid hydration mismatch: icons depend on the resolved color scheme. */}
      {mounted ? (
        <>
          <Sun className="h-[1.2rem] w-[1.2rem] rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
          <Moon className="absolute h-[1.2rem] w-[1.2rem] rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
        </>
      ) : (
        <Sun className="h-[1.2rem] w-[1.2rem]" />
      )}
      <span className="sr-only">Toggle theme</span>
    </button>
  )
}
