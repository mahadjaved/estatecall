# Watermelon UI migration

The CRM's component layer was rebuilt on [Watermelon UI](https://ui.watermelon.sh/c)
while the app stayed on **Tailwind CSS v3.4** and **React 18**. This document is
the plan the migration was executed against: what was replaced, how the two
framework gaps were bridged, what was deliberately left alone, and how the
result is verified.

---

## 1. Scope inventory

### Replaced — primitives

Every primitive below is the Watermelon component, installed verbatim from the
Watermelon registry and adapted by `scripts/watermelon/install.mjs`.

| CRM file | Watermelon source | Notes |
| --- | --- | --- |
| `ui/button.tsx` | `watermelon-ui/button.tsx` | `forwardRef` added for React 18 |
| `ui/input.tsx` | `watermelon-ui/input.tsx` | `forwardRef` added |
| `ui/textarea.tsx` | `watermelon-ui/textarea.tsx` | `forwardRef` added |
| `ui/label.tsx` | `watermelon-ui/label.tsx` | |
| `ui/badge.tsx` | `watermelon-ui/badge.tsx` | |
| `ui/card.tsx` | `watermelon-ui/card.tsx` | |
| `ui/avatar.tsx` | `watermelon-ui/avatar.tsx` | `forwardRef` added |
| `ui/avatar-group.tsx` | `watermelon-ui/avatar-group.tsx` | |
| `ui/skeleton.tsx` | `watermelon-ui/skeleton.tsx` | |
| `ui/separator.tsx` | `watermelon-ui/separator.tsx` | |
| `ui/switch.tsx` | `watermelon-ui/switch.tsx` | |
| `ui/checkbox.tsx` | `watermelon-ui/checkbox.tsx` | |
| `ui/radio-group.tsx` | `watermelon-ui/radio-group.tsx` | `forwardRef` added |
| `ui/table.tsx` | `watermelon-ui/table.tsx` | |
| `ui/select.tsx` | `watermelon-ui/select.tsx` | extended with the CRM's option `description` |
| `ui/tabs.tsx` | `watermelon-ui/tabs.tsx` | animated, `forwardRef` added |
| `ui/dialog.tsx` | `watermelon-ui/dialog.tsx` | animated, `forwardRef` added |
| `ui/alert-dialog.tsx` | `watermelon-ui/alert-dialog.tsx` | animated |
| `ui/sheet.tsx` | `watermelon-ui/sheet.tsx` | animated |
| `ui/popover.tsx` | `watermelon-ui/popover.tsx` | animated |
| `ui/dropdown-menu.tsx` | `watermelon-ui/dropdown-menu.tsx` | animated, `forwardRef` added |
| `ui/hover-card.tsx` | `watermelon-ui/hover-card.tsx` | |
| `ui/sidebar.tsx` | `watermelon-ui/sidebar.tsx` | the CRM's dashboard navigation |
| `ui/accordion.tsx` | `watermelon-ui/accordion.tsx` | |
| `ui/collapsible.tsx` | `watermelon-ui/collapsible.tsx` | |
| `ui/alert.tsx` | `watermelon-ui/alert.tsx` | |
| `ui/breadcrumb.tsx` | `watermelon-ui/breadcrumb.tsx` | |
| `ui/pagination.tsx` | `watermelon-ui/pagination.tsx` | upstream `!value` bug fixed |
| `ui/progress.tsx` | `watermelon-ui/progress.tsx` | |
| `ui/toggle.tsx` | `watermelon-ui/toggle.tsx` | |
| `ui/toggle-group.tsx` | `watermelon-ui/toggle-group.tsx` | `forwardRef` added |
| `ui/spinner.tsx` | `watermelon-ui/spinner.tsx` | |
| `ui/command.tsx` | `ui/command.tsx` | cmdk primitives |
| `ui/input-group.tsx` | `ui/input-group.tsx` | |
| `ui/slider.tsx` | `ui/slider.tsx` | |
| `ui/scroll-area.tsx` | `ui/scroll-area.tsx` | |
| `ui/navigation-menu.tsx` | `ui/navigation-menu.tsx` | |
| `ui/sonner.tsx` | `ui/sonner.tsx` | toast position pinned to `top-right` |
| `ui/calendar.tsx` | `watermelon-ui/calendar.tsx` | **adapted to react-day-picker v10** |
| `watermelon-ui/command-search.tsx` | `watermelon-ui/command-search.tsx` | |
| `watermelon-ui/tooltip-animated.tsx` | `watermelon-ui/tooltip-animated.tsx` | |
| `watermelon-ui/tooltip-radix.tsx` | `watermelon-ui/tooltip-radix.tsx` | |

### Rebuilt — CRM composites

These are CRM-specific, so they stay hand-written — but they are rebuilt *on*
the Watermelon primitives rather than on the old shadcn ones.

| CRM composite | Rebuilt on |
| --- | --- |
| `ui/input-group.tsx` | Watermelon `Input`, `Textarea`, `Button` |
| `ui/select-menu.tsx` | Watermelon `Select` (with the option-description patch) |
| `ui/confirm-dialog.tsx` | Watermelon `AlertDialog` — Promise-based `useConfirm()` |
| `ui/data-table.tsx` | Watermelon `Table`, `Input`, `Button`, `Skeleton`, `SelectMenu`, `DropdownMenu` |
| `ui/date-range-picker.tsx` | Watermelon `Calendar`, `Popover`, `Button` |
| `ui/color-picker.tsx` | Watermelon `Slider`, `Input`, `Popover` |
| `components/global-search.tsx` | Watermelon's command-search pattern (floating palette, grouped rows, kbd hints) |
| `app/(dashboard)/sidebar.tsx` | Watermelon `Sidebar` primitives — see below |

#### The dashboard sidebar

The sidebar was the last piece of the shell to move, and the one component
whose *contract* changed rather than its markup. The old hand-rolled sidebar
was a shadcn-style primitive: `group/sidebar` + `data-state=collapsed`, an
off-canvas panel, and a floating or flush surface chosen by the dashboard's
sticky preference. Watermelon's `Sidebar` expresses the same ideas
differently, so the CRM file was adapted rather than copied:

| CRM behaviour | Watermelon equivalent |
| --- | --- |
| collapsed panel shrinks to a 4rem rail | `collapsible="icon"` + `--sidebar-width-icon: 4rem` |
| collapsed state selectors | `group-data-[collapsible=icon]:…` (Watermelon marks the panel with `data-collapsible`, not `data-state`) |
| floating panel / flush sticky panel | `variant="floating"` / `variant="sidebar"` |
| scroll fades at the top and bottom of the link list | kept — a local `SidebarScrollArea` wraps Watermelon's `SidebarContent` and fades it |
| active row tinted with the accent | kept — `data-[active=true]:!bg-primary/10` overrides Watermelon's neutral wash |
| badge collapses to a dot in the rail | kept — the count chip is hidden by Watermelon in icon mode, so the rail gets a dot |
| collapse state in `localStorage` + the `estatecall:sidebar-preference` event | unchanged — the provider is still controlled |

Two details are worth calling out because they are easy to lose:

- **The collapsed rail has to stay on screen.** Watermelon's default is
  `collapsible="offcanvas"`, which slides the panel away entirely — and the
  rail is where the *expand* control lives, so the sidebar could not be
  reopened. `collapsible="icon"` keeps it.
- **The panel sits above the header's blur.** The header's progressive blur
  is a fixed, page-wide overlay at `z-10`, so the sidebar is raised to
  `z-30`; otherwise the blur paints over the top of the panel.

### Deliberately unchanged

These are the CRM's own identity, not shadcn leftovers, and have their own
tests:

- `ui/gooey-input.tsx` — the glass search field
- `ui/gradual-blur.tsx` — the progressive header blur
- `dock/Dock.tsx` + `dock/Dock.css` — the macOS-style dock. It already follows
  the Watermelon dock pattern (floating rounded bar, chip tiles, spring
  magnification, selected-item dot), and it carries the accent colour, the
  context menus and the badge/indicator behaviour that Watermelon's simpler
  dock does not have.
- `ui/peak-chart.tsx`, `ui/crm-peak-chart.tsx`, `ui/data-table-columns.tsx` —
  CRM-specific charts and columns

---

## 2. The two framework gaps

Watermelon targets **Tailwind v4** and **React 19**. This app is on **Tailwind
v3.4** and **React 18**. Both gaps are bridged by
`scripts/watermelon/install.mjs`, which copies the registry source, rewrites
the Tailwind v4-only syntax, applies the React 18 adaptations, and writes the
result into `src/components/ui`.

### 2.1 Tailwind v4 → v3 translation rules

Every rule is applied to class strings only, and each one has an exact v3
equivalent.

| v4 syntax | v3 equivalent | Rule |
| --- | --- | --- |
| `size-(--cell-size)` | `size-[var(--cell-size)]` | v4 arbitrary-value shorthand |
| `--spacing(8)` | `calc(var(--spacing)*8)` | v4 spacing function |
| `shadow-xs` / `shadow-2xs` | `shadow-sm` | renamed shadow scale |
| `rounded-xs` | `rounded-sm` | renamed radius scale |
| `outline-hidden` | `outline-none` | renamed outline utility |
| `bg-linear-*` / `bg-conic-*` / `bg-radial-*` | `bg-gradient-*` / `bg-conic-gradient-*` / `bg-radial-gradient-*` | renamed gradient utilities |
| `duration-400` | `duration-[400ms]` | extended duration scale |
| `ease-[…]` | `ease-[…]` | kept — v3 supports arbitrary timing functions |
| `*:data-[x=y]:…` | `[&>[data-x=y]]:…` | universal child variant |
| `**:data-[x=y]:…` | `[&_[data-x=y]]:…` | all-descendants variant |
| `[.border-b]:…` | `[&.border-b]:…` | self-class variant |
| `origin-top-center` | `origin-top` | renamed origin utility |
| `has-data-[x=y]:…` | `[&[data-x=y]]:…` | v4 `has-*` variant |
| `in-data-[x=y]:…` | *(variant dropped)* | v4 `:in()` relational selector has no v3 equivalent |
| `…!` | `!…` | trailing important marker |

Two rules produce selectors Tailwind v3 cannot express and are therefore
resolved in CSS or avoided:

- `has-focus:` is written `has-[:focus]:`, which v3 supports.
- `rtl:**:[.rdp-button\_next>svg]:rotate-180` becomes
  `rtl:[&_svg]:rotate-180` on the button itself, because v4's `:**:` and the
  `rdp-*` class names are both gone in v10.

`scripts/watermelon/check-classes.mjs` proves the result: it extracts every
class string from the installed components, compiles them with the project's
real Tailwind config, and fails if any class produces no CSS.

```
✓ 53 files, 705 classes — every class compiles under Tailwind v3.
```

### 2.2 React 19 → React 18 adaptations

| v19 assumption | v18 reality | Fix |
| --- | --- | --- |
| `ref` is an ordinary prop | `ref` is special and cannot reach a function component | `React.forwardRef` on the component, with the ref threaded to the DOM node |
| `RefObject<T \| null>` | `RefObject<T>` | explicit casts at the use site |
| `useImperativeHandle(ref, …)` | `ref` arrives as `LegacyRef<T>` | `ref as React.Ref<T> \| undefined` |
| `children.props.ref` | the ref lives on the element, and reading `props.ref` warns | read `children.ref` instead |

The `forwardRef` work is not optional. Radix's `Dialog.Portal` wraps every
child in `<Portal asChild>`, which clones that child **with a ref** — so
`DialogOverlay` and `DialogContent` must be `forwardRef` components or React
18 drops the ref and logs *"Function components cannot be given refs"*. The
same applies to the dropdown menu, tabs and tooltips.

Two more components sit on that path and needed the same treatment:

- `watermelon-ui/tooltip-animated.tsx` — its `Slot` is the clone-and-merge
  helper every `asChild` in the library goes through. It is rendered *with* a
  ref, so it is now a `forwardRef` component, and it reads a child's ref from
  `children.ref` rather than `children.props.ref` (React 18 warns that
  `ref` is not a prop). `TooltipTriggerPrimitive` forwards its ref for the
  same reason.
- `ui/sidebar.tsx` — `HighlightItem` measures its own box to drive the hover
  highlight. Under React 18 the ref never reached it, the measurement never
  happened and the highlight did not move.
- `ui/avatar.tsx` — the dashboard's user menu uses the avatar as its
  `DropdownMenuTrigger`, and Radix clones that trigger *with a ref*. Without
  `forwardRef` the avatar dropped it and React 18 logged *"Function
  components cannot be given refs"*.

The adaptations live in the installer as `FILE_PATCHES`, so a later installer
run reproduces them instead of silently reverting to the v19 source.

### 2.3 react-day-picker v9 → v10

Watermelon's calendar targets react-day-picker **v9**; the app runs **v10**.

| v9 | v10 | Handling |
| --- | --- | --- |
| `classNames.table` | `classNames.month_grid` | renamed in the adapted source |
| `getDefaultClassNames()` merges | still exported in v10 | kept, so the `rdp-*` classes still land |
| `Root` receives `rootRef` | unchanged | kept |
| `DayButton` receives `day` + `modifiers` | unchanged | kept |
| `has-focus:` | `has-[:focus]:` | translated by the installer |

The adapted source lives at `scripts/watermelon/sources/calendar.tsx` and is
installed by the same pipeline as every other component, so a future installer
run reproduces it rather than overwriting it with the v9 source.

One correction worth recording: the first hand-written version of the calendar
used `--cell-size:calc(var(--spacing)*32)`, which is **128 px** — four times
Watermelon's intended 32 px cell. The installer now emits
`calc(var(--spacing)*8)`.

---

## 3. Accent preservation

The accent colour is the app's principal styling behaviour and is unchanged.

- **Before first paint** — `components/accent-boot-script.tsx` reads
  `estatecall.accent` from `localStorage` and writes `--primary`,
  `--primary-foreground` and `--ring` onto `<html>`, plus a `<style>` block
  with the dark-mode overrides. It also migrates the legacy
  `monochrome`/`monochrome-dark` *themes* into the accent dimension.
- **At runtime** — `components/accent-persistence.tsx` watches `<html>` for
  `class`/`style` mutations (next-themes rewrites both) and re-asserts the
  stored accent when it has gone missing.
- **In the components** — every installed Watermelon component colours itself
  with `bg-primary`, `text-primary-foreground`, `ring-ring` and the other
  tokens. No component hard-codes a colour, which
  `tests/accent-regression.test.tsx` enforces.

The four themes — light, dark, monochrome and monochrome-dark — each declare
`--primary`, `--primary-foreground`, `--ring` and the 32 `--sidebar*` tokens
the Watermelon sidebar reads.

---

## 4. API compatibility

The rule throughout was: **keep the exported names and the accepted props**.
A component that is imported in twenty places must keep working.

- Every file keeps its original export list. `ConfirmDialog`, `DataTable`,
  `SelectMenu` and `InputGroup` keep their CRM-specific props (`description`,
  `destructive`, `tone`, `isActive`, …).
- `useConfirm()` still returns a Promise and still resolves to `true`/`false`.
- The sidebar's collapse state still round-trips through
  `estatecall_sidebar_collapsed` and the `estatecall:sidebar-preference`
  event.
- The dock's accent colour still comes from `deriveAccentTokens(hex)`, so it
  follows the accent like the rest of the app.
- The toast position stays `top-right`, where the app's toasts have always
  appeared.

---

## 5. Accessibility and keyboard

Watermelon's overlays are Radix-based, so focus trapping, escape handling,
`aria-modal` and roving focus come from Radix rather than from anything
re-implemented here. What the migration had to preserve:

- every overlay still opens with the keyboard and closes with `Escape`;
- the dropdown menu opens with `ArrowDown` as well as a pointer;
- the tooltip opens on focus as well as hover;
- the select reports its value through `onChange` and mirrors the description
  into the trigger;
- the confirm dialog is announced as a dialog and resolves its promise.

`tests/watermelon-smoke.test.tsx` drives all of this in a real DOM.

The shell has its own suite, `tests/dashboard-shell.test.cjs`: it renders the
sidebar in jsdom and checks that a collapsed sidebar stays on screen as an
icon rail with a reachable expand control, that collapsing still persists
`estatecall_sidebar_collapsed` and broadcasts
`estatecall:sidebar-preference`, that the sticky preference still picks the
flush panel, and that every navigation row keeps an accessible name — in the
collapsed rail the visible label is hidden, so the link states its name
explicitly.

---

## 6. Gates

| Gate | Command | Result |
| --- | --- | --- |
| Types | `npm run type-check` | 0 errors |
| Lint | `npm run lint` | 0 errors (28 pre-existing warnings) |
| Classes | `node scripts/watermelon/check-classes.mjs …` | 705 classes, all compile |
| Build | `npm run build` | exit 0, full route report |
| Components | `npm run test:watermelon` | 21/21 |
| Accent | `npm run test:accent` | 8/8 |
| Shell | `node --test tests/dashboard-shell.test.cjs` | 5/5 |
| Existing suites | `npm run test:voice`, `test:whatsapp-drafts`, `tests/*.test.cjs` | 83/83 |

---

## 7. Visual regression matrix

Check each cell after a component or theme change: open the dashboard, the
leads table, a dialog, the dropdown menu, the select, the toast stack, the
calendar and the global search.

|  | Light | Dark | Monochrome | Monochrome dark | Custom accent |
| --- | --- | --- | --- | --- | --- |
| Button (all variants) | ☐ | ☐ | ☐ | ☐ | ☐ |
| Inputs, textarea, select | ☐ | ☐ | ☐ | ☐ | ☐ |
| Dialog / alert dialog / sheet | ☐ | ☐ | ☐ | ☐ | ☐ |
| Popover / dropdown menu / tooltip | ☐ | ☐ | ☐ | ☐ | ☐ |
| Tabs (animated indicator) | ☐ | ☐ | ☐ | ☐ | ☐ |
| Table / data table | ☐ | ☐ | ☐ | ☐ | ☐ |
| Sidebar (expanded + collapsed) | ☐ | ☐ | ☐ | ☐ | ☐ |
| Global search palette | ☐ | ☐ | ☐ | ☐ | ☐ |
| Calendar | ☐ | ☐ | ☐ | ☐ | ☐ |
| Toast | ☐ | ☐ | ☐ | ☐ | ☐ |
| Dock (dock mode) | ☐ | ☐ | ☐ | ☐ | ☐ |

**Accent checks** (in every theme cell above):

- ☐ The accent hex chosen in Settings reaches `--primary` and `--ring`.
- ☐ Switching light ↔ dark keeps the accent.
- ☐ The monochrome option greys the whole UI, including the dock.
- ☐ A near-black or near-white custom hex falls back to monochrome rather
  than inventing a hue.
- ☐ No flash of the default teal on first paint.
- ☐ A reload restores the stored accent.

---

## 8. Phased order (as executed)

1. **Inventory and decisions** — scope, Tailwind strategy, composite strategy,
   overlay strategy.
2. **Installer bridge** — `install.mjs`, the class scanner, the React 18
   patches, the Tailwind translation rules.
3. **Primitives** — the 43 components above, installed and type-checked.
4. **Composites** — input group, select menu, confirm dialog, data table,
   date range picker, colour picker, global search.
5. **Shell** — sidebar, dock, header, command search.
6. **Regression** — accent, themes, accessibility, build gates.

## 9. Re-running the migration

```bash
git clone --depth 1 https://github.com/WatermelonCorp/watermellon-registry.git /tmp/wm-registry-repo
node scripts/watermelon/install.mjs
node scripts/watermelon/check-classes.mjs --allow "…" src/components/ui src/components/watermelon-ui
```

The installer is idempotent: it always starts from the registry source, so a
run can never leave a half-adapted file behind.
