#!/usr/bin/env node
/**
 * Install Watermelon UI components into this app.
 *
 * Watermelon ships its components as a shadcn registry — the code is copied
 * into the consuming project, which is exactly what this script does. Source
 * of truth: github.com/WatermelonCorp/watermellon-registry
 * (`src/components/watermelon-ui/*.tsx`).
 *
 * The one thing this script does *beyond* a plain copy is the Tailwind
 * version bridge. Watermelon targets Tailwind v4; this app runs Tailwind
 * v3.4, and Tailwind never errors on an unknown utility — it just emits no
 * CSS for it. Every v4-only utility is therefore rewritten to its v3
 * equivalent by `transform()` below, and `check-classes.mjs` is the gate
 * that proves nothing was missed.
 *
 * Usage:
 *   node scripts/watermelon/install.mjs [--src <watermelon-ui dir>] [--only <name,..>]
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const ROOT = resolve(new URL('../..', import.meta.url).pathname)

/* ------------------------------------------------------------------ args */

const argv = process.argv.slice(2)
let SRC = '/tmp/wm-registry-repo/src/components/watermelon-ui'
let only = null
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--src') SRC = resolve(ROOT, argv[++i])
  else if (argv[i] === '--only') only = new Set((argv[++i] ?? '').split(','))
}

const UI = join(ROOT, 'src/components/ui')

/**
 * Locally adapted sources.
 *
 * A few Watermelon components target a different version of one of their
 * dependencies than this app runs. Those files live here, in the same
 * Tailwind-v4 dialect as upstream, and the installer still runs them through
 * the same transform and patch pipeline — so the adaptation is reviewable
 * and reproducible rather than a hand-edited file that a later installer run
 * would silently undo.
 */
const OVERRIDES = join(ROOT, 'scripts/watermelon/sources')

/* ------------------------------------------------------------- manifest */

/**
 * source file (in the Watermelon repo)  →  target path (in this app).
 *
 * `src/components/watermelon-ui` in the Watermelon repo is the canonical
 * location; the registry publishes them with `target: components/ui/<name>.tsx`,
 * which is where they land here — the import path `@/components/ui/<name>`
 * stays valid for every existing call site.
 */
const MANIFEST = [
  ['button.tsx', 'button.tsx'],
  ['input.tsx', 'input.tsx'],
  ['label.tsx', 'label.tsx'],
  ['badge.tsx', 'badge.tsx'],
  ['card.tsx', 'card.tsx'],
  ['avatar.tsx', 'avatar.tsx'],
  ['avatar-group.tsx', 'avatar-group.tsx'],
  ['skeleton.tsx', 'skeleton.tsx'],
  ['separator.tsx', 'separator.tsx'],
  ['switch.tsx', 'switch.tsx'],
  ['checkbox.tsx', 'checkbox.tsx'],
  ['radio-group.tsx', 'radio-group.tsx'],
  ['textarea.tsx', 'textarea.tsx'],
  ['table.tsx', 'table.tsx'],
  ['select.tsx', 'select.tsx'],
  ['tooltip.tsx', 'tooltip.tsx'],
  ['dialog.tsx', 'dialog.tsx'],
  ['alert-dialog.tsx', 'alert-dialog.tsx'],
  ['sheet.tsx', 'sheet.tsx'],
  ['popover.tsx', 'popover.tsx'],
  ['dropdown-menu.tsx', 'dropdown-menu.tsx'],
  ['hover-card.tsx', 'hover-card.tsx'],
  ['tabs.tsx', 'tabs.tsx'],
  ['sidebar.tsx', 'sidebar.tsx'],
  ['accordion.tsx', 'accordion.tsx'],
  ['collapsible.tsx', 'collapsible.tsx'],
  ['alert.tsx', 'alert.tsx'],
  ['breadcrumb.tsx', 'breadcrumb.tsx'],
  ['pagination.tsx', 'pagination.tsx'],
  ['progress.tsx', 'progress.tsx'],
  ['toggle.tsx', 'toggle.tsx'],
  ['toggle-group.tsx', 'toggle-group.tsx'],
  ['spinner.tsx', 'spinner.tsx'],
  ['calendar.tsx', 'calendar.tsx'],
  ['ui/slider.tsx', 'slider.tsx'],
  ['ui/navigation-menu.tsx', 'navigation-menu.tsx'],
  ['ui/sonner.tsx', 'sonner.tsx'],
  ['ui/command.tsx', 'command.tsx'],
  ['ui/input-group.tsx', 'input-group.tsx'],
  ['ui/scroll-area.tsx', 'scroll-area.tsx'],
  ['command-search.tsx', '../watermelon-ui/command-search.tsx'],
  ['tooltip-animated.tsx', '../watermelon-ui/tooltip-animated.tsx'],
  ['tooltip-radix.tsx', '../watermelon-ui/tooltip-radix.tsx'],
]

/* ------------------------------------------------------------ transforms */

/**
 * Tailwind v4 → v3.4 utility rewrites.
 *
 * Every entry is a Tailwind *class* rewrite, so the rules run against the
 * whole file text with word boundaries. The order matters: the more specific
 * patterns run first so that e.g. `shadow-2xs` is not partially consumed by
 * the `shadow-xs` rule.
 */
const TRANSFORMS = [
  // v4 arbitrary-value shorthand: `size-(--cell-size)` → `size-[var(--cell-size)]`
  {
    name: 'v4 arbitrary-value shorthand',
    re: /\b([a-z][a-z0-9-]*-)\((--[a-z0-9-]+)\)/g,
    to: (_, prefix, varName) => `${prefix}[var(${varName})]`,
  },

  // v4's `[.border-b]:` means "this element, when it also carries the
  // `border-b` class". Tailwind v3 has no utility variants, but the arbitrary
  // variant `[&.border-b]:` generates the same selector.
  {
    name: 'self-class variant',
    re: /\[\.([a-z0-9-]+)\]:/g,
    to: (_, utility) => `[&.${utility}]:`,
  },

  // v4's `**:` variant means "any descendant". Tailwind v3 has no such
  // variant, but an arbitrary descendant selector expresses the same thing.
  {
    name: 'all-descendants variant',
    re: /\*\*:((data|aria)-\[([a-z-]+)=([^\]]+)\]):/g,
    to: (_, _variant, prefix, attribute, value) =>
      `[&_[${prefix}-${attribute}=${value}]]:`,
  },

  // v4 has a dedicated `origin-top-center`; v3's `origin-top` already sets
  // the vertical origin and leaves the horizontal one at the centre.
  {
    name: 'origin-top-center',
    re: /\borigin-top-center\b/g,
    to: 'origin-top',
  },

  // v4's spacing function: `--spacing(8)` → `calc(var(--spacing) * 8)`.
  // v3 has the `--spacing` token but no call syntax.
  {
    name: 'v4 spacing function',
    re: /--spacing\((\d+(?:\.\d+)?)\)/g,
    to: (_, amount) => `calc(var(--spacing)*${amount})`,
  },

  // v4 renamed shadow scale. Watermelon's `shadow-xs` is a 1px hairline;
  // v3's `shadow-sm` is the closest equivalent.
  { name: 'shadow-2xs', re: /\bshadow-2xs\b/g, to: 'shadow-sm' },
  { name: 'shadow-xs', re: /\bshadow-xs\b/g, to: 'shadow-sm' },

  // v4 halved the smallest radius step.
  { name: 'rounded-xs', re: /\brounded-xs\b/g, to: 'rounded-sm' },

  // v4 renamed `outline-none` → `outline-hidden` (same computed style).
  { name: 'outline-hidden', re: /\boutline-hidden\b/g, to: 'outline-none' },

  // v4 renamed the gradient utilities.
  { name: 'bg-linear-*', re: /\bbg-linear-/g, to: 'bg-gradient-' },
  { name: 'bg-conic-*', re: /\bbg-conic-/g, to: 'bg-conic-gradient-' },
  { name: 'bg-radial-*', re: /\bbg-radial-/g, to: 'bg-radial-gradient-' },

  // v4 only knows the `aria-invalid` shorthand; v3 needs the arbitrary form.
  {
    name: 'aria-invalid variant',
    re: /\baria-invalid:/g,
    to: 'aria-[invalid=true]:',
  },

  // v4 has `ease-[…]`; v3 only ships the four named easings, so the
  // arbitrary cubic-bezier becomes an arbitrary property.
  {
    name: 'ease-[…] arbitrary timing function',
    re: /\bease-\[([^\]]+)\]/g,
    to: (_, value) => `[transition-timing-function:${value}]`,
  },

  // v4 `duration-400` (400ms); v3 has no 400ms step.
  { name: 'duration-400', re: /\bduration-400\b/g, to: 'duration-[400ms]' },

  // v3's `duration-*` is a fixed scale — arbitrary durations are not
  // supported, so they become an arbitrary property instead.
  {
    name: 'duration-[…] arbitrary duration',
    re: /\bduration-\[(\d+(?:\.\d+)?m?s)\]/g,
    to: (_, value) => `[transition-duration:${value}]`,
  },

  // v4 added centre-aligned origins; v3's `origin-top` / `origin-bottom`
  // are already centred on that axis.
  { name: 'origin-top-center', re: /\borigin-top-center\b/g, to: 'origin-top' },
  { name: 'origin-bottom-center', re: /\borigin-bottom-center\b/g, to: 'origin-bottom' },

  // v4 `has-data-[x=y]:` → v3 `has-[[data-x=y]]:`
  {
    name: 'has-data-[…] variant',
    re: /\bhas-data-\[([^\]]+)\]/g,
    to: (_, inner) => `has-[[data-${inner}]]`,
  },

  // v4 `has-focus:` → v3 `has-[:focus]:`
  { name: 'has-focus variant', re: /\bhas-focus:/g, to: 'has-[:focus]:' },

  // v4 `[.foo]:` means "this element has class .foo"; v3 needs the `&`.
  {
    name: 'element-has-class variant',
    re: /\[(\.[a-z0-9_-]+(?:\.[a-z0-9_-]+)*)\](?=[:])/g,
    to: (_, classes) => `[&${classes}]`,
  },

  // v4 `*:` targets every direct child; v3 spells that `[&>…]:`.
  // The `*` in v4 stands for "any direct child", which the v3 selector
  // already implies, so the variants that follow are folded into it:
  //   `*:[span]:`      → `[&>span]:`
  //   `*:data-[x=y]:`  → `[&>[data-x=y]]:`
  //   `*:hover:`       → `[&>*]:hover:`
  {
    name: 'universal child variant (data/aria)',
    re: /(^|[\s"'`:])\*:((data|aria)-\[([^\]]+)\]):/g,
    to: (_, lead, _variant, kind, inner) => `${lead}[&>[${kind}-${inner}]]:`,
  },
  {
    name: 'universal child variant (arbitrary)',
    re: /(^|[\s"'`:])\*:\[([^\]]+)\]:/g,
    to: (_, lead, inner) => `${lead}[&>${inner}]:`,
  },
  {
    name: 'universal child variant',
    re: /(^|[\s"'`:])\*:([a-z-]+:)/g,
    to: (_, lead, rest) => `${lead}[&>*]:${rest}`,
  },

  // v4 `**:` targets all descendants. Watermelon only uses it to flip the
  // react-day-picker chevrons in RTL, where the v3 form is `[&_…]`.
  {
    name: 'universal descendant variant',
    re: /\*\*:\[/g,
    to: '[&_',
  },

  // v4 puts the important marker last (`p-0!`); v3 puts it first (`!p-0`).
  {
    name: 'trailing important marker',
    re: /([a-z0-9-]+)\!(?=[\s"'`:])/g,
    to: '!$1',
  },

  // v4 `in-data-[…]:` uses the `:in()` relational selector, which v3 has no
  // equivalent for. The underlying utility is kept without the variant.
  {
    name: 'in-* variant',
    re: /\bin-data-\[[^\]]+\]:/g,
    to: '',
  },

  // Upstream suppresses `@typescript-eslint/no-explicit-any`, a rule this
  // repository does not enable — leaving the directives in place only produces
  // "unused eslint-disable" warnings.
  {
    name: 'unused eslint-disable directives',
    re: /^[ \t]*\/\/ eslint-disable-next-line @typescript-eslint\/no-explicit-any\n/gm,
    to: '',
  },
]

/**
 * Apply every transform, returning the new source plus a tally of what fired.
 */
function transform(source) {
  let out = source
  const fired = []
  for (const { name, re, to } of TRANSFORMS) {
    re.lastIndex = 0
    if (!re.test(out)) continue
    re.lastIndex = 0
    out = out.replace(re, to)
    fired.push(name)
  }
  return { out, fired }
}

/* ------------------------------------------------------- React 18 patches */

/**
 * Watermelon is developed against React 19, where `useRef` returns a mutable
 * `RefObject` and `RefAttributes['ref']` is `Ref<T>` rather than the React 18
 * `LegacyRef<T>` (which still allows string refs). This app runs React 18, so
 * a handful of type-level adjustments are needed. They are behaviour-neutral —
 * every patch below changes a *type*, never a runtime value.
 */
const REACT18_PATCHES = [
  {
    name: 'mutable ref objects',
    re: /React\.useRef<(HTMLDivElement|HTMLButtonElement|SVGSVGElement|HTMLSpanElement|HTMLAnchorElement)>\(null\)/g,
    to: (_, type) => `React.useRef<${type} | null>(null)`,
  },
  {
    name: 'mutable ref assignment',
    re: /\(ref as React\.RefObject<([^>]+)>\)\.current = /g,
    to: (_, type) => `(ref as React.MutableRefObject<${type}>).current = `,
  },
  {
    // React 18's `useImperativeHandle` takes `Ref<T>`; the component's `ref`
    // prop arrives as `LegacyRef<T>`.
    name: 'imperative handle ref type',
    re: /React\.useImperativeHandle\(ref, \(\) => ([\w.]+)\.current as (\w+)\)/g,
    to: (_, obj, type) =>
      `React.useImperativeHandle(ref as React.Ref<${type}> | undefined, () => ${obj}.current as ${type})`,
  },
]

function patchReact18(source) {
  let out = source
  const fired = []
  for (const { name, re, to } of REACT18_PATCHES) {
    re.lastIndex = 0
    if (!re.test(out)) continue
    re.lastIndex = 0
    out = out.replace(re, to)
    fired.push(name)
  }
  return { out, fired }
}

/**
 * File-specific patches.
 *
 * These are the places where the React 18 / React 19 typing split cannot be
 * resolved by a generic rule, plus one genuine upstream bug (Watermelon's
 * `Pagination` uses `!value` — a boolean — where it means `value`).
 *
 * Every patch is type-only unless noted; the runtime behaviour is untouched.
 * A patch that no longer matches is reported as an error so the script never
 * silently drifts away from upstream.
 */
const FILE_PATCHES = {
  'button.tsx': [
    {
      // React 18 needs `forwardRef` for a component to receive a ref (React 19
      // passes it as an ordinary prop). Watermelon is developed against React
      // 19, so the ref is threaded in explicitly here. Markup and classes are
      // untouched.
      from: `function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot : "button"

  return (
    <Comp
      data-slot="button"`,
      to: `const Button = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<"button"> &
    VariantProps<typeof buttonVariants> & {
      asChild?: boolean
    }
>(
  (
    {
      className,
      variant = "default",
      size = "default",
      asChild = false,
      ...props
    },
    ref
  ) => {
    const Comp = asChild ? Slot : "button"

    return (
      <Comp
        ref={ref}
        data-slot="button"`,
      note: 'forwardRef',
    },
    {
      from: `      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}`,
      to: `        data-variant={variant}
        data-size={size}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export type ButtonProps = React.ComponentProps<typeof Button>`,
      note: 'forwardRef body',
    },
  ],
  'input.tsx': [
    {
      from: `function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}`,
      to: `const Input = React.forwardRef<
  HTMLInputElement,
  React.ComponentProps<"input">
>(({ className, type, ...props }, ref) => {
  return (
    <input
      ref={ref}
      type={type}`,
      note: 'forwardRef',
    },
    {
      from: `      {...props}
    />
  )
}

export { Input }`,
      to: `        {...props}
      />
    )
})
Input.displayName = "Input"

export { Input }`,
      note: 'forwardRef body',
    },
  ],
  'textarea.tsx': [
    {
      from: `function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"`,
      to: `const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentProps<"textarea">
>(({ className, ...props }, ref) => {
  return (
    <textarea
      ref={ref}
      data-slot="textarea"`,
      note: 'forwardRef',
    },
    {
      from: `      {...props}
    />
  )
}

export { Textarea }`,
      to: `        {...props}
      />
    )
})
Textarea.displayName = "Textarea"

export { Textarea }`,
      note: 'forwardRef body',
    },
  ],
  'pagination.tsx': [
    {
      // Upstream bug: `!value` is the boolean negation of the page number, so
      // a controlled Pagination rendered "false" instead of the page.
      from: 'const currentPage = isControlled ? !value : internalPage;',
      to: 'const currentPage = isControlled ? value! : internalPage;',
      note: 'fix controlled page value',
    },
  ],
  'select.tsx': [
    {
      // The CRM's select menu renders a second line under each option. The
      // label still goes through `ItemText`, so Radix mirrors only the label
      // into the (single-line) trigger.
      from: `function SelectItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Item>) {`,
      to: `function SelectItem({
  className,
  children,
  description,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Item> & {
  description?: React.ReactNode
}) {`,
      note: 'description prop',
    },
    {
      from: `        "focus:bg-accent focus:text-accent-foreground [&_svg:not([class*='text-'])]:text-muted-foreground relative flex w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&>span]:last:flex [&>span]:last:items-center [&>span]:last:gap-2",
        className
      )}`,
      to: `        "focus:bg-accent focus:text-accent-foreground [&_svg:not([class*='text-'])]:text-muted-foreground relative flex w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&>span]:last:flex [&>span]:last:items-center [&>span]:last:gap-2",
        description && "flex-col items-start gap-0.5",
        className
      )}`,
      note: 'description layout',
    },
    {
      from: `      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>`,
      to: `      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      {description ? (
        <span className="text-[11px] leading-snug text-muted-foreground">
          {description}
        </span>
      ) : null}
    </SelectPrimitive.Item>`,
      note: 'description markup',
    },
  ],
  'dropdown-menu.tsx': [
    {
      from: 'ref={highlightedRef}',
      to: 'ref={highlightedRef as React.Ref<HTMLDivElement>}',
      note: 'ref type',
      all: true,
    },
  ],
  'avatar-group.tsx': [
    {
      from: 'ref={arrowRef}',
      to: 'ref={arrowRef as React.Ref<SVGSVGElement>}',
      note: 'ref type',
      all: true,
    },
    {
      from: `{...rendered.data.contentProps}`,
      to: `{...(rendered.data.contentProps as typeof rendered.data.contentProps & {
                    ref?: React.Ref<HTMLDivElement>;
                  })}`,
      note: 'spread ref type',
    },
  ],
  'dialog.tsx': [
    {
      // React 18 cannot hand a ref to a plain function component, and Radix's
      // `Dialog.Portal` wraps every child in `<Portal asChild>`, which clones
      // that child with a ref. Under React 18 the ref was therefore dropped
      // ("Function components cannot be given refs"), so the overlay and the
      // content panel never received their DOM node. `forwardRef` restores the
      // React 19 behaviour explicitly.
      from: `function DialogOverlay({ className, ...props }: DialogOverlayProps) {
  return (
    <DialogOverlayPrimitive
      className={cn('fixed inset-0 z-50 bg-black/50', className)}
      {...props}
    />
  );
}`,
      to: `const DialogOverlay = React.forwardRef<HTMLDivElement, DialogOverlayProps>(
  ({ className, ...props }, ref) => {
    return (
      <DialogOverlayPrimitive
        ref={ref}
        className={cn('fixed inset-0 z-50 bg-black/50', className)}
        {...props}
      />
    );
  },
);
DialogOverlay.displayName = 'DialogOverlay';`,
      note: 'DialogOverlay forwardRef',
    },
    {
      from: `function DialogContent({
  className,
  children,
  showCloseButton = true,
  ...props
}: DialogContentProps) {
  return (
    <DialogPortalPrimitive>
      <DialogOverlay />
      <DialogContentPrimitive
        className={cn(`,
      to: `const DialogContent = React.forwardRef<HTMLDivElement, DialogContentProps>(
  ({
    className,
    children,
    showCloseButton = true,
    ...props
  }, ref) => {
  return (
    <DialogPortalPrimitive>
      <DialogOverlay />
      <DialogContentPrimitive
        ref={ref}
        className={cn(`,
      note: 'DialogContent forwardRef',
    },
    {
      from: `      </DialogContentPrimitive>
    </DialogPortalPrimitive>
  );
}`,
      to: `      </DialogContentPrimitive>
    </DialogPortalPrimitive>
  );
});
DialogContent.displayName = 'DialogContent';`,
      note: 'DialogContent forwardRef body',
    },
    {
      from: `function DialogOverlayPrimitive({
  transition = { duration: 0.2, ease: 'easeInOut' },
  ...props
}: DialogOverlayProps) {
  return (
    <DialogPrime.Overlay data-slot="dialog-overlay" asChild forceMount>
      <motion.div
        key="dialog-overlay"`,
      to: `const DialogOverlayPrimitive = React.forwardRef<
  HTMLDivElement,
  DialogOverlayProps
>(
  (
    {
      transition = { duration: 0.2, ease: 'easeInOut' },
      ...props
    },
    ref,
  ) => {
  return (
    <DialogPrime.Overlay data-slot="dialog-overlay" asChild forceMount>
      <motion.div
        ref={ref}
        key="dialog-overlay"`,
      note: 'DialogOverlayPrimitive forwardRef',
    },
    {
      from: `        {...props}
      />
    </DialogPrime.Overlay>
  );
}`,
      to: `        {...props}
      />
    </DialogPrime.Overlay>
  );
});
DialogOverlayPrimitive.displayName = 'DialogOverlayPrimitive';`,
      note: 'DialogOverlayPrimitive forwardRef body',
    },
    {
      from: `function DialogContentPrimitive({
  from = 'top',
  onOpenAutoFocus,
  onCloseAutoFocus,
  onEscapeKeyDown,
  onPointerDownOutside,
  onInteractOutside,
  transition = { type: 'spring', stiffness: 150, damping: 25 },
  ...props
}: DialogContentPrimitiveProps) {`,
      to: `const DialogContentPrimitive = React.forwardRef<
  HTMLDivElement,
  DialogContentPrimitiveProps
>(
  (
    {
      from = 'top',
      onOpenAutoFocus,
      onCloseAutoFocus,
      onEscapeKeyDown,
      onPointerDownOutside,
      onInteractOutside,
      transition = { type: 'spring', stiffness: 150, damping: 25 },
      ...props
    },
    ref,
  ) => {`,
      note: 'DialogContentPrimitive forwardRef',
    },
    {
      from: `      <motion.div
        key="dialog-content"`,
      to: `      <motion.div
        ref={ref}
        key="dialog-content"`,
      note: 'DialogContentPrimitive ref target',
    },
    {
      from: `        {...props}
      />
    </DialogPrime.Content>
  );
}`,
      to: `        {...props}
      />
    </DialogPrime.Content>
  );
});
DialogContentPrimitive.displayName = 'DialogContentPrimitive';`,
      note: 'DialogContentPrimitive forwardRef body',
    },
  ],
  'ui/sonner.tsx': [
    {
      from: `      theme={theme as ToasterProps["theme"]}
      className="toaster group"`,
      to: `      theme={theme as ToasterProps["theme"]}
      position="top-right"
      className="toaster group"`,
      note: 'toast position',
    },
  ],
  'tabs.tsx': [
    {
      from: `transition={{ type: 'spring', stiffness: 200, damping: 25 }}
      {...props}`,
      to: `transition={{ type: 'spring', stiffness: 200, damping: 25 }}
      {...(props as typeof props & { ref?: React.Ref<HTMLDivElement> })}`,
      note: 'spread ref type',
    },
  ],
}

const FILE_PATCHES_EXTRA = {
  'avatar.tsx': [
    {
      // The avatar is the trigger of the dashboard's user menu, and Radix's
      // `DropdownMenuTrigger asChild` clones its child *with a ref*. React 18
      // drops that ref on a function component ("Function components cannot be
      // given refs"), which leaves the trigger without an anchor.
      from: `function Avatar({
  className,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Root>) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      className={cn(
        "relative flex size-8 shrink-0 overflow-hidden rounded-full",
        className
      )}
      {...props}
    />
  )
}`,
      to: `const Avatar = React.forwardRef<
  React.ElementRef<typeof AvatarPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Root>
>(
  (
    {
      className,
      ...props
    },
    ref,
  ) => {
    return (
      <AvatarPrimitive.Root
        ref={ref}
        data-slot="avatar"
        className={cn(
          "relative flex size-8 shrink-0 overflow-hidden rounded-full",
          className
        )}
        {...props}
      />
    )
  },
)
Avatar.displayName = "Avatar"`,
      note: 'Avatar forwardRef',
    },
    {
      from: `function AvatarImage({
  className,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Image>) {
  return (
    <AvatarPrimitive.Image
      data-slot="avatar-image"
      className={cn("aspect-square size-full", className)}
      {...props}
    />
  )
}`,
      to: `const AvatarImage = React.forwardRef<
  React.ElementRef<typeof AvatarPrimitive.Image>,
  React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Image>
>(
  (
    {
      className,
      ...props
    },
    ref,
  ) => {
    return (
      <AvatarPrimitive.Image
        ref={ref}
        data-slot="avatar-image"
        className={cn("aspect-square size-full", className)}
        {...props}
      />
    )
  },
)
AvatarImage.displayName = "AvatarImage"`,
      note: 'AvatarImage forwardRef',
    },
    {
      from: `function AvatarFallback({
  className,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Fallback>) {
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn(
        "bg-muted flex size-full items-center justify-center rounded-full",
        className
      )}
      {...props}
    />
  )
}`,
      to: `const AvatarFallback = React.forwardRef<
  React.ElementRef<typeof AvatarPrimitive.Fallback>,
  React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Fallback>
>(
  (
    {
      className,
      ...props
    },
    ref,
  ) => {
    return (
      <AvatarPrimitive.Fallback
        ref={ref}
        data-slot="avatar-fallback"
        className={cn(
          "bg-muted flex size-full items-center justify-center rounded-full",
          className
        )}
        {...props}
      />
    )
  },
)
AvatarFallback.displayName = "AvatarFallback"`,
      note: 'AvatarFallback forwardRef',
    },
  ],
  'tooltip-animated.tsx': [
    {
      from: 'ref={arrowRef}',
      to: 'ref={arrowRef as React.Ref<SVGSVGElement>}',
      note: 'ref type',
      all: true,
    },
    {
      from: `{...rendered.data.contentProps}`,
      to: `{...(rendered.data.contentProps as typeof rendered.data.contentProps & {
                    ref?: React.Ref<HTMLDivElement>;
                  })}`,
      note: 'spread ref type',
    },
    {
      // React 18 hands a ref to a function component as a special prop, so a
      // component that wants one has to be wrapped in `forwardRef`. Watermelon's
      // `Slot` is the clone-and-merge helper every `asChild` in the library
      // goes through; without the wrapper the trigger's DOM node is dropped
      // ("Function components cannot be given refs") and the tooltip has
      // nothing to anchor to.
      from: `function Slot<T extends HTMLElement = HTMLElement>({
  children,
  ref,
  ...props
}: SlotProps<T>) {
  if (!React.isValidElement(children)) return null;

  const ComponentType = getMotionComponent(children.type as React.ElementType);

  const { ref: childRef, ...childProps } = children.props as AnyProps;`,
      to: `const Slot = React.forwardRef(function Slot<T extends HTMLElement = HTMLElement>(
  {
    children,
    ...props
  }: SlotProps<T>,
  ref: React.ForwardedRef<any>,
) {
  if (!React.isValidElement(children)) return null;

  const ComponentType = getMotionComponent(children.type as React.ElementType);

  // React 18 keeps a child's ref on the element itself. Reading it from
  // \`props.ref\` warns ("ref is not a prop") and yields \`undefined\`.
  const childProps = { ...(children.props as AnyProps) };
  const childRef = (children as unknown as { ref?: React.Ref<T> }).ref;`,
      note: 'Slot forwardRef',
    },
    {
      from: `    <ComponentType {...mergedProps} ref={mergeRefs(childRef as React.Ref<T>, ref)} />
  );
}

export {
  Slot,`,
      to: `    <ComponentType {...mergedProps} ref={mergeRefs(childRef as React.Ref<T>, ref)} />
  );
}) as unknown as <T extends HTMLElement = HTMLElement>(
  props: SlotProps<T> & { ref?: React.Ref<any> },
) => React.JSX.Element;

export {
  Slot,`,
      note: 'Slot forwardRef body',
    },
    {
      // `Slot` is a `forwardRef` component now, so the two branches of this
      // union carry different ref types and TypeScript intersects them into
      // something no ref satisfies. The trigger forwards one DOM node either
      // way, so the union is widened once, here.
      from: `  const Component = asChild ? Slot : motion.div;`,
      to: `  const Component = (asChild ? Slot : motion.div) as React.ComponentType<any>;`,
      note: 'trigger component union',
    },
    {
      // The trigger is rendered through `Slot`, so it is handed the reference
      // element's DOM node. Under React 18 that only arrives when the
      // component forwards its ref.
      from: `function TooltipTriggerPrimitive({
  ref,
  onMouseEnter,
  onMouseLeave,
  onFocus,
  onBlur,
  onPointerDown,
  asChild = false,
  ...props
}: TooltipTriggerPrimitveProps) {`,
      to: `const TooltipTriggerPrimitive = React.forwardRef(function TooltipTriggerPrimitive(
  {
    onMouseEnter,
    onMouseLeave,
    onFocus,
    onBlur,
    onPointerDown,
    asChild = false,
    ...props
  }: TooltipTriggerPrimitveProps,
  ref: React.ForwardedRef<HTMLDivElement>,
) {`,
      note: 'TooltipTriggerPrimitive forwardRef',
    },
    {
      from: `      {...props}
    />
  );
}

function getStrictContext<T>(`,
      to: `      {...props}
    />
  );
});

function getStrictContext<T>(`,
      note: 'TooltipTriggerPrimitive forwardRef body',
    },
  ],
  'sidebar.tsx': [
    {
      // `HighlightItem` measures its own box to drive the hover highlight.
      // Under React 18 the ref it is handed never reaches the function
      // component, so the measurement never happens and the highlight does not
      // move. `forwardRef` restores it.
      from: `function HighlightItem<T extends React.ElementType>({
  ref,
  as,
  children,
  id,
  value,
  className,
  style,
  transition,
  disabled = false,
  activeClassName,
  exitDelay,
  asChild = false,
  forceUpdateBounds,
  ...props
}: HighlightItemProps<T>) {`,
      to: `const HighlightItem = React.forwardRef(function HighlightItem<
  T extends React.ElementType,
>(
  {
    as,
    children,
    id,
    value,
    className,
    style,
    transition,
    disabled = false,
    activeClassName,
    exitDelay,
    asChild = false,
    forceUpdateBounds,
    ...props
  }: HighlightItemProps<T>,
  ref: React.ForwardedRef<HTMLDivElement>,
) {`,
      note: 'HighlightItem forwardRef',
    },
    {
      from: `      {React.cloneElement(element, {
        style: { position: 'relative', zIndex: 1 },
        className: element.props.className,
        ...getNonOverridingDataAttributes(element, {
          ...dataAttributes,
          'data-slot': 'motion-highlight-item',
        }),
      })}
    </Component>
  ) : (
    children
  );
}

export {`,
      to: `      {React.cloneElement(element, {
        style: { position: 'relative', zIndex: 1 },
        className: element.props.className,
        ...getNonOverridingDataAttributes(element, {
          ...dataAttributes,
          'data-slot': 'motion-highlight-item',
        }),
      })}
    </Component>
  ) : (
    children
  );
}) as unknown as <T extends React.ElementType>(
  props: HighlightItemProps<T> & { ref?: React.Ref<HTMLDivElement> },
) => React.JSX.Element;

export {`,
      note: 'HighlightItem forwardRef body',
    },
  ],
}
Object.assign(FILE_PATCHES, FILE_PATCHES_EXTRA)

function applyFilePatches(source, patches, fileName) {
  let out = source
  const fired = []
  for (const patch of patches ?? []) {
    if (!out.includes(patch.from)) {
      console.error(
        `  ! patch did not match in ${fileName}: ${patch.note}\n    expected: ${patch.from.slice(0, 80)}`
      )
      process.exitCode = 1
      continue
    }
    out = out.split(patch.from).join(patch.to)
    fired.push(patch.note)
  }
  return { out, fired }
}

/* ----------------------------------------------------------------- main */

if (!existsSync(SRC)) {
  console.error(`Watermelon source not found at ${SRC}`)
  console.error('Clone it with:')
  console.error('  git clone --depth 1 https://github.com/WatermelonCorp/watermellon-registry.git')
  process.exit(2)
}

let installed = 0
const report = []

for (const [source, target] of MANIFEST) {
  if (only && !only.has(source)) continue
  const overridePath = join(OVERRIDES, source)
  const srcPath = existsSync(overridePath)
    ? overridePath
    : source.startsWith('ui/')
      ? join(dirname(SRC), source)
      : join(SRC, source)
  if (!existsSync(srcPath)) {
    console.warn(`skip ${source} (not in ${SRC})`)
    continue
  }

  const raw = readFileSync(srcPath, 'utf8')
  const { out: transformed, fired } = transform(raw)
  const { out: react18, fired: patched } = patchReact18(transformed)
  const { out, fired: filePatched } = applyFilePatches(react18, FILE_PATCHES[source], source)

  const dest = join(UI, target)
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, out)
  installed++
  report.push({
    component: source,
    target,
    adapted: existsSync(overridePath),
    fired: [...fired, ...patched, ...filePatched],
  })
}

console.log(`installed ${installed} Watermelon component(s) into src/components/ui\n`)
for (const entry of report) {
  const note = entry.fired.length ? entry.fired.join(', ') : 'no rewrite needed'
  const adapted = entry.adapted ? ' [adapted]' : ''
  console.log(
    `  ${entry.component.padEnd(22)} → ${entry.target.padEnd(34)} ${note}${adapted}`,
  )
}
