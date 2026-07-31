"use client"

import * as React from "react"
import { Moon, Sun, Palette, Contrast } from "lucide-react"
import { useTheme } from "next-themes"
import { saveDashboardPreference } from "@/components/dashboard-preferences-sync"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"

/**
 * Monochrome theme approach:
 * - We register four themes with next-themes: light, dark, monochrome (light-base), monochrome-dark (dark-base).
 * - The UI exposes three selectable modes: Light, Dark, Monochrome.
 * - When user selects Monochrome, we preserve their current base (light/dark) to decide which variant to apply:
 *   if they were in dark or monochrome-dark → monochrome-dark, else → monochrome.
 * - If already in monochrome family and they select Monochrome again, we toggle base (light ↔ dark) so monochrome itself has light/dark variants.
 * - When exiting monochrome to Light/Dark, we just set light/dark directly.
 * - This satisfies requirement that monochrome should distinguish light-base and dark-base variant internally,
 *   and that it works correctly whether user is in light or dark mode when enabling it.
 * - Accent boot script and applyAccentToDocument both check for monochrome classes and skip overwriting primary colors,
 *   preserving grayscale palette.
 */

export function ModeToggle() {
  const { theme, setTheme, resolvedTheme } = useTheme()
  const [mounted, setMounted] = React.useState(false)

  React.useEffect(() => setMounted(true), [])

  const current = theme || resolvedTheme || "light"
  const isMonochrome = current === "monochrome" || current === "monochrome-dark"
  const isDarkBase = current === "dark" || current === "monochrome-dark"

  const handleSelect = (mode: "light" | "dark" | "monochrome") => {
    if (mode === "monochrome") {
      if (isMonochrome) {
        // Toggle base within monochrome family
        const next = current === "monochrome" ? "monochrome-dark" : "monochrome"
        setTheme(next)
        saveDashboardPreference({ theme: next } as any)
      } else {
        // Enter monochrome preserving current base
        const next = isDarkBase ? "monochrome-dark" : "monochrome"
        setTheme(next)
        saveDashboardPreference({ theme: next } as any)
      }
    } else {
      setTheme(mode)
      saveDashboardPreference({ theme: mode } as any)
    }
  }

  if (!mounted) {
    return (
      <Button variant="outline" size="icon" className="rounded-xl w-9 h-9 shadow-soft">
        <Sun className="h-[1.2rem] w-[1.2rem]" />
      </Button>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          className="relative rounded-xl w-9 h-9 border-input bg-background shadow-soft hover:bg-accent hover:text-accent-foreground transition-colors"
          title="Toggle theme"
        >
          <Sun
            className={cn(
              "h-[1.2rem] w-[1.2rem] transition-all",
              isMonochrome
                ? "rotate-0 scale-0 opacity-0 absolute"
                : isDarkBase
                  ? "rotate-0 scale-0 opacity-0 absolute"
                  : "rotate-0 scale-100 opacity-100"
            )}
          />
          <Moon
            className={cn(
              "h-[1.2rem] w-[1.2rem] transition-all absolute",
              isMonochrome
                ? "rotate-0 scale-0 opacity-0"
                : isDarkBase
                  ? "rotate-0 scale-100 opacity-100"
                  : "rotate-90 scale-0 opacity-0"
            )}
          />
          <Palette
            className={cn(
              "h-[1.2rem] w-[1.2rem] transition-all absolute",
              isMonochrome ? "rotate-0 scale-100 opacity-100" : "rotate-90 scale-0 opacity-0"
            )}
          />
          <span className="sr-only">Toggle theme</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel className="text-xs uppercase tracking-wider text-muted-foreground">
          Theme
        </DropdownMenuLabel>
        <DropdownMenuItem
          onClick={() => handleSelect("light")}
          className={cn("flex items-center gap-2", !isMonochrome && !isDarkBase && "bg-accent")}
        >
          <Sun className="w-4 h-4" />
          Light
          {!isMonochrome && !isDarkBase && <span className="ml-auto text-xs">●</span>}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => handleSelect("dark")}
          className={cn("flex items-center gap-2", !isMonochrome && isDarkBase && "bg-accent")}
        >
          <Moon className="w-4 h-4" />
          Dark
          {!isMonochrome && isDarkBase && <span className="ml-auto text-xs">●</span>}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => handleSelect("monochrome")}
          className={cn("flex items-center gap-2", isMonochrome && "bg-accent")}
        >
          <Contrast className="w-4 h-4" />
          <span className="flex-1">Monochrome</span>
          {isMonochrome && <span className="text-[10px] text-muted-foreground">{isDarkBase ? "Dark" : "Light"}</span>}
        </DropdownMenuItem>
        {isMonochrome && (
          <div className="px-2 py-1.5 text-[10px] text-muted-foreground">
            Click again to toggle {isDarkBase ? "light" : "dark"} base
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
