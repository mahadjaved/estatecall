'use client'

/**
 * Sidebar primitives, following shadcn's Sidebar composition
 * (SidebarProvider / Sidebar / Header / Content / Group / Menu / Footer).
 *
 * Adapted in two ways this app depends on:
 *
 *  1. The panel floats — it is inset with a margin, rounded and bordered,
 *     rather than flush to the viewport edge. That is this dashboard's
 *     existing look, so the `floating` behaviour is the default here instead
 *     of an opt-in variant.
 *
 *  2. Collapsed/expanded state is *not* owned by this file. It already lives
 *     in localStorage under `estatecall_sidebar_collapsed` and is broadcast on
 *     `estatecall:sidebar-preference`, which the header and main content column
 *     read via `useSidebarCollapsed()`. The provider therefore takes a
 *     controlled `open`/`onOpenChange` pair so that contract is preserved
 *     exactly.
 */

import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

const SIDEBAR_WIDTH = '16rem'
const SIDEBAR_WIDTH_ICON = '4rem'
const SIDEBAR_WIDTH_MOBILE = '18rem'
const SIDEBAR_KEYBOARD_SHORTCUT = 'b'

interface SidebarContextValue {
  state: 'expanded' | 'collapsed'
  open: boolean
  setOpen: (open: boolean) => void
  openMobile: boolean
  setOpenMobile: (open: boolean) => void
  isMobile: boolean
  toggleSidebar: () => void
}

const SidebarContext = React.createContext<SidebarContextValue | null>(null)

export function useSidebar() {
  const context = React.useContext(SidebarContext)
  if (!context) throw new Error('useSidebar must be used within a SidebarProvider.')
  return context
}

/** Matches Tailwind's `lg` breakpoint, which the layout already switches on. */
function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState(false)
  React.useEffect(() => {
    const query = window.matchMedia('(max-width: 1023px)')
    const update = () => setIsMobile(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return isMobile
}

export const SidebarProvider = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<'div'> & {
    defaultOpen?: boolean
    open?: boolean
    onOpenChange?: (open: boolean) => void
  }
>(({ defaultOpen = true, open: openProp, onOpenChange, className, style, children, ...props }, ref) => {
  const isMobile = useIsMobile()
  const [openMobile, setOpenMobile] = React.useState(false)
  const [internalOpen, setInternalOpen] = React.useState(defaultOpen)

  const open = openProp ?? internalOpen
  const setOpen = React.useCallback(
    (next: boolean) => {
      if (onOpenChange) onOpenChange(next)
      else setInternalOpen(next)
    },
    [onOpenChange]
  )

  const toggleSidebar = React.useCallback(() => {
    if (isMobile) setOpenMobile(!openMobile)
    else setOpen(!open)
  }, [isMobile, openMobile, open, setOpen])

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === SIDEBAR_KEYBOARD_SHORTCUT && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        toggleSidebar()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [toggleSidebar])

  const value = React.useMemo<SidebarContextValue>(
    () => ({
      state: open ? 'expanded' : 'collapsed',
      open,
      setOpen,
      openMobile,
      setOpenMobile,
      isMobile,
      toggleSidebar,
    }),
    [open, setOpen, openMobile, isMobile, toggleSidebar]
  )

  return (
    <SidebarContext.Provider value={value}>
      <div
        ref={ref}
        data-slot="sidebar-wrapper"
        style={
          {
            '--sidebar-width': SIDEBAR_WIDTH,
            '--sidebar-width-icon': SIDEBAR_WIDTH_ICON,
            ...style,
          } as React.CSSProperties
        }
        className={cn('flex h-screen w-full overflow-hidden bg-background', className)}
        {...props}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  )
})
SidebarProvider.displayName = 'SidebarProvider'

export const Sidebar = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<'div'> & {
    side?: 'left' | 'right'
    /**
     * `floating` (default) renders the app's inset, rounded, shadowed card.
     * `sidebar` renders a normal full-height sidebar stuck to the viewport
     * edge — the "Sticky sidebar" experimental preference.
     */
    variant?: 'floating' | 'sidebar'
  }
>(({ side = 'left', variant = 'floating', className, children, ...props }, ref) => {
  const { isMobile, state, openMobile, setOpenMobile } = useSidebar()
  const sticky = variant === 'sidebar'

  // Mobile renders in a Sheet, so the panel is an overlay rather than a
  // permanently reserved column. The variant only affects the desktop panel.
  if (isMobile) {
    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile}>
        <SheetContent
          side={side}
          className="w-[--sidebar-width-mobile] bg-transparent p-3 [&>button]:hidden"
          style={{ '--sidebar-width-mobile': SIDEBAR_WIDTH_MOBILE } as React.CSSProperties}
        >
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <div className="flex h-full w-full flex-col">{children}</div>
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <aside
      ref={ref}
      data-state={state}
      data-variant={variant}
      data-slot="sidebar"
      className={cn(
        'group/sidebar hidden shrink-0 lg:flex',
        // z-20 keeps the panel above the header's fixed scroll-fade overlay,
        // which is z-10 and spans the full viewport width. Without it the fade
        // paints over the top of the sidebar as the page scrolls.
        'z-20',
        // Floating: an inset card with its own margins. Sticky: flush and
        // full-height, stuck to the side of the viewport.
        sticky
          ? 'sticky top-0 h-screen flex-col'
          : 'relative my-3 h-[calc(100vh-1.5rem)] flex-col',
        sticky ? '' : side === 'left' ? 'ml-3' : 'mr-3',
        'transition-[width] duration-300 ease-in-out',
        state === 'collapsed' ? 'w-[--sidebar-width-icon]' : 'w-[--sidebar-width]',
        className
      )}
      {...props}
    >
      {/* Inner surface. Floating: the rounded card the app is built around.
          Sticky: a flush surface edged with a hairline border on the viewport
          side instead of margins + radius + shadow. */}
      <div
        className={cn(
          'flex h-full flex-col overflow-hidden bg-background',
          sticky
            ? side === 'left'
              ? 'w-full border-r'
              : 'w-full border-l'
            : 'rounded-2xl border border-border shadow-soft'
        )}
      >
        {children}
      </div>
    </aside>
  )
})
Sidebar.displayName = 'Sidebar'

export const SidebarHeader = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      data-slot="sidebar-header"
      className={cn(
        'flex shrink-0 items-center px-4 py-3.5',
        'group-data-[state=collapsed]/sidebar:justify-center group-data-[state=collapsed]/sidebar:px-2',
        className
      )}
      {...props}
    />
  )
)
SidebarHeader.displayName = 'SidebarHeader'

export const SidebarFooter = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      data-slot="sidebar-footer"
      className={cn(
        'shrink-0 p-3 group-data-[state=collapsed]/sidebar:p-2',
        className
      )}
      {...props}
    />
  )
)
SidebarFooter.displayName = 'SidebarFooter'

/**
 * Scrollable middle region.
 *
 * Carries the app's scroll fades: links dissolve into the panel background as
 * they pass under the header and footer. The fades are only shown when content
 * is genuinely hidden in that direction, so the first link is never covered at
 * rest. `--background` is used so it tracks light, dark and monochrome.
 */
export const SidebarContent = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'>>(
  ({ className, children, ...props }, ref) => {
    const viewportRef = React.useRef<HTMLDivElement>(null)
    const [canScrollUp, setCanScrollUp] = React.useState(false)
    const [canScrollDown, setCanScrollDown] = React.useState(false)

    React.useEffect(() => {
      const viewport = viewportRef.current
      if (!viewport) return
      const update = () => {
        setCanScrollUp(viewport.scrollTop > 1)
        setCanScrollDown(
          viewport.scrollTop + viewport.clientHeight < viewport.scrollHeight - 1
        )
      }
      update()
      viewport.addEventListener('scroll', update, { passive: true })
      const observer = new ResizeObserver(update)
      observer.observe(viewport)
      if (viewport.firstElementChild) observer.observe(viewport.firstElementChild)
      return () => {
        viewport.removeEventListener('scroll', update)
        observer.disconnect()
      }
    }, [])

    return (
      <div className="relative min-h-0 flex-1">
        <div
          ref={viewportRef}
          data-slot="sidebar-content"
          className={cn('no-scrollbar h-full overflow-y-auto', className)}
          {...props}
        >
          <div ref={ref}>{children}</div>
        </div>
        <div
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-background to-transparent transition-opacity duration-200',
            canScrollUp ? 'opacity-100' : 'opacity-0'
          )}
        />
        <div
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-background to-transparent transition-opacity duration-200',
            canScrollDown ? 'opacity-100' : 'opacity-0'
          )}
        />
      </div>
    )
  }
)
SidebarContent.displayName = 'SidebarContent'

export const SidebarGroup = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      data-slot="sidebar-group"
      className={cn('relative flex w-full min-w-0 flex-col', className)}
      {...props}
    />
  )
)
SidebarGroup.displayName = 'SidebarGroup'

/**
 * Group heading.
 *
 * Sentence case rather than the previous uppercase + wide tracking, and it
 * collapses to nothing in icon mode where a text label has no room.
 */
export const SidebarGroupLabel = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<'div'> & { asChild?: boolean }
>(({ className, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : 'div'
  return (
    <Comp
      ref={ref}
      data-slot="sidebar-group-label"
      className={cn(
        'flex h-8 shrink-0 items-center px-3 text-xs font-medium text-muted-foreground',
        'transition-[margin,opacity] duration-200 ease-in-out',
        'group-data-[state=collapsed]/sidebar:mt-0 group-data-[state=collapsed]/sidebar:h-0 group-data-[state=collapsed]/sidebar:overflow-hidden group-data-[state=collapsed]/sidebar:opacity-0',
        className
      )}
      {...props}
    />
  )
})
SidebarGroupLabel.displayName = 'SidebarGroupLabel'

export const SidebarGroupContent = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      data-slot="sidebar-group-content"
      className={cn('w-full text-sm', className)}
      {...props}
    />
  )
)
SidebarGroupContent.displayName = 'SidebarGroupContent'

export const SidebarMenu = React.forwardRef<HTMLUListElement, React.ComponentProps<'ul'>>(
  ({ className, ...props }, ref) => (
    <ul
      ref={ref}
      data-slot="sidebar-menu"
      className={cn('flex w-full min-w-0 flex-col gap-1', className)}
      {...props}
    />
  )
)
SidebarMenu.displayName = 'SidebarMenu'

export const SidebarMenuItem = React.forwardRef<HTMLLIElement, React.ComponentProps<'li'>>(
  ({ className, ...props }, ref) => (
    <li
      ref={ref}
      data-slot="sidebar-menu-item"
      className={cn('group/menu-item relative', className)}
      {...props}
    />
  )
)
SidebarMenuItem.displayName = 'SidebarMenuItem'

const sidebarMenuButtonVariants = cva(
  cn(
    'peer/menu-button relative flex w-full items-center gap-3 overflow-hidden rounded-xl px-3 py-2 text-left text-sm font-medium outline-none transition-all',
    'focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
    '[&>svg]:size-4 [&>svg]:shrink-0',
    // Icon mode: a centred square, matching the collapsed rail.
    'group-data-[state=collapsed]/sidebar:mx-auto group-data-[state=collapsed]/sidebar:size-10 group-data-[state=collapsed]/sidebar:justify-center group-data-[state=collapsed]/sidebar:gap-0 group-data-[state=collapsed]/sidebar:p-0',
    'group-data-[state=collapsed]/sidebar:[&>svg]:size-5'
  ),
  {
    variants: {
      isActive: {
        true: 'bg-primary/10 text-primary shadow-xs',
        false: 'text-muted-foreground hover:bg-muted hover:text-foreground',
      },
    },
    defaultVariants: { isActive: false },
  }
)

export const SidebarMenuButton = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<'button'> &
    VariantProps<typeof sidebarMenuButtonVariants> & {
      asChild?: boolean
      /** Shown as a tooltip only while collapsed, where the label is hidden. */
      tooltip?: string
    }
>(({ asChild = false, isActive = false, tooltip, className, ...props }, ref) => {
  const Comp = asChild ? Slot : 'button'
  const { state, isMobile } = useSidebar()

  const button = (
    <Comp
      ref={ref}
      data-slot="sidebar-menu-button"
      data-active={isActive}
      className={cn(sidebarMenuButtonVariants({ isActive }), className)}
      {...props}
    />
  )

  if (!tooltip || state !== 'collapsed' || isMobile) return button

  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="right">{tooltip}</TooltipContent>
    </Tooltip>
  )
})
SidebarMenuButton.displayName = 'SidebarMenuButton'

/**
 * Count pill on a menu row.
 *
 * Collapses to a small dot in icon mode — a number would not fit inside a
 * 40px square without overlapping the icon.
 */
export const SidebarMenuBadge = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'>>(
  ({ className, children, ...props }, ref) => (
    <>
      <div
        ref={ref}
        data-slot="sidebar-menu-badge"
        className={cn(
          'ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-semibold tabular-nums text-primary-foreground',
          'group-data-[state=collapsed]/sidebar:hidden',
          className
        )}
        {...props}
      >
        {children}
      </div>
      <span
        aria-hidden
        className="pointer-events-none absolute right-1.5 top-1.5 hidden size-2.5 rounded-full bg-primary ring-2 ring-background group-data-[state=collapsed]/sidebar:block"
      />
    </>
  )
)
SidebarMenuBadge.displayName = 'SidebarMenuBadge'

/** Toggles the sidebar. Rendered by the app in the header, next to the brand. */
export const SidebarTrigger = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<'button'>
>(({ className, onClick, ...props }, ref) => {
  const { toggleSidebar } = useSidebar()
  return (
    <button
      ref={ref}
      data-slot="sidebar-trigger"
      onClick={(event) => {
        onClick?.(event)
        toggleSidebar()
      }}
      className={className}
      {...props}
    />
  )
})
SidebarTrigger.displayName = 'SidebarTrigger'
