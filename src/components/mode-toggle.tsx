"use client"

import * as React from "react"
import { Moon, Sun } from "lucide-react"
import { useTheme } from "next-themes"
import { saveDashboardPreference } from "@/components/dashboard-preferences-sync"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

/**
 * Top-bar theme toggle.
 *
 * Provides a single-click switch between light and dark. Monochrome is no
 * longer a mode here — it lives alongside Teal / Custom in the Appearance
 * accent picker — so this control only ever flips light <-> dark.
 */
export function ModeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = React.useState(false)

  React.useEffect(() => setMounted(true), [])

  const isDark = resolvedTheme === "dark"

  const toggle = () => {
    const next = isDark ? "light" : "dark"
    setTheme(next)
    saveDashboardPreference({ theme: next } as any)
  }

  if (!mounted) {
    return (
      <Button variant="outline" size="icon" className="rounded-xl w-9 h-9 shadow-soft">
        <Sun className="h-[1.2rem] w-[1.2rem]" />
      </Button>
    )
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          onClick={toggle}
          className="relative rounded-xl w-9 h-9 border-input bg-background shadow-soft hover:bg-accent hover:text-accent-foreground transition-colors"
          aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
        >
          <Sun
            className={cn(
              "h-[1.2rem] w-[1.2rem] transition-all",
              isDark
                ? "rotate-90 scale-0 opacity-0 absolute"
                : "rotate-0 scale-100 opacity-100"
            )}
          />
          <Moon
            className={cn(
              "h-[1.2rem] w-[1.2rem] transition-all absolute",
              isDark
                ? "rotate-0 scale-100 opacity-100"
                : "rotate-90 scale-0 opacity-0"
            )}
          />
          <span className="sr-only">Toggle theme</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>{isDark ? "Switch to light mode" : "Switch to dark mode"}</TooltipContent>
    </Tooltip>
  )
}
