"use client"

import * as React from "react"
import { Moon, Sun } from "lucide-react"
import { useTheme } from "next-themes"
import { saveDashboardPreference } from '@/components/dashboard-preferences-sync'

export function ModeToggle() {
  const { setTheme, resolvedTheme } = useTheme()

  const toggle = () => {
    const next = resolvedTheme === 'light' ? 'dark' : 'light'
    setTheme(next)
    saveDashboardPreference({ theme: next })
  }

  return (
    <button
      onClick={() => setTheme(theme === "light" ? "dark" : "light")}
      className="relative inline-flex items-center justify-center rounded-lg w-9 h-9 border border-input bg-background shadow-soft hover:bg-accent hover:text-accent-foreground transition-colors"
      title="Toggle theme"
    >
      <Sun className="h-[1.2rem] w-[1.2rem] rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
      <Moon className="absolute h-[1.2rem] w-[1.2rem] rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
      <span className="sr-only">Toggle theme</span>
    </button>
  )
}
