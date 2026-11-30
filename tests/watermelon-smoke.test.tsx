/**
 * Runtime smoke test for the Watermelon UI migration.
 *
 * Watermelon's dialog, sheet, popover, dropdown and alert dialog are
 * Motion-animated, portal-based overlays. A type-check cannot prove those
 * open, trap focus or dismiss — this test renders each swapped component in
 * a real DOM and drives it.
 *
 * Run with:  npm run test:watermelon
 */

import assert from 'node:assert/strict'
import test, { afterEach, before } from 'node:test'
import { JSDOM } from 'jsdom'
import * as React from 'react'

/* ------------------------------------------------------------------ DOM */

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: false,
})

const g = globalThis as unknown as Record<string, unknown>
g.window = dom.window
g.document = dom.window.document
Object.defineProperty(globalThis, 'navigator', {
  value: dom.window.navigator,
  configurable: true,
  writable: true,
})

/* Radix and React reach for a lot of browser globals — `Event`, `CustomEvent`,
   `HTMLFormElement`, `PointerEvent` — and construct them from the *global*
   scope rather than from `ownerDocument.defaultView`. Anything jsdom
   provides but the Node global lacks is copied across, otherwise Radix
   dispatches an event jsdom refuses to accept. */
for (const key of Object.getOwnPropertyNames(dom.window)) {
  if (key in globalThis) continue
  if (key.startsWith('_')) continue
  const descriptor = Object.getOwnPropertyDescriptor(dom.window, key)
  if (!descriptor) continue
  try {
    Object.defineProperty(globalThis, key, descriptor)
  } catch {
    /* some window properties are not redefinable — safe to skip */
  }
}
g.Event = dom.window.Event
g.CustomEvent = dom.window.CustomEvent
g.MouseEvent = dom.window.MouseEvent
g.PointerEvent = dom.window.PointerEvent
g.KeyboardEvent = dom.window.KeyboardEvent
g.FocusEvent = dom.window.FocusEvent
g.UIEvent = dom.window.UIEvent
g.HTMLElement = dom.window.HTMLElement
g.Element = dom.window.Element
g.Node = dom.window.Node
g.SVGElement = dom.window.SVGElement
g.MutationObserver = dom.window.MutationObserver
g.getComputedStyle = dom.window.getComputedStyle
g.requestAnimationFrame = (cb: FrameRequestCallback) =>
  dom.window.setTimeout(() => cb(Date.now()), 16)
g.cancelAnimationFrame = (id: number) => dom.window.clearTimeout(id)
g.IS_REACT_ACT_ENVIRONMENT = true

/* jsdom implements neither of these, and Radix and Motion both use them. */
if (!dom.window.requestAnimationFrame) {
  dom.window.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    dom.window.setTimeout(() => cb(Date.now()), 16)) as never
  dom.window.cancelAnimationFrame = ((id: number) =>
    dom.window.clearTimeout(id)) as never
}
if (!dom.window.HTMLElement.prototype.scrollIntoView) {
  dom.window.HTMLElement.prototype.scrollIntoView = () => {}
}

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
g.ResizeObserver = ResizeObserverStub
dom.window.ResizeObserver = ResizeObserverStub as never

class DOMRectStub {
  constructor(
    public x = 0,
    public y = 0,
    public width = 0,
    public height = 0
  ) {}
  get top() {
    return this.y
  }
  get left() {
    return this.x
  }
  get right() {
    return this.x + this.width
  }
  get bottom() {
    return this.y + this.height
  }
  toJSON() {
    return this
  }
}
g.DOMRect = DOMRectStub
dom.window.DOMRect = DOMRectStub as never

/* --------------------------------------------------------------- imports */

/* The components are imported inside `before()` so the jsdom globals above
   are in place before React and Radix capture them. */

let render: any
let screen: any
let fireEvent: any
let cleanup: any
let Button: any
let Input: any
let Textarea: any
let Label: any
let Badge: any
let Card: any
let CardContent: any
let CardDescription: any
let CardFooter: any
let CardHeader: any
let CardTitle: any
let Avatar: any
let AvatarFallback: any
let Separator: any
let Skeleton: any
let Switch: any
let Checkbox: any
let RadioGroup: any
let RadioGroupItem: any
let Slider: any
let Table: any
let TableBody: any
let TableCell: any
let TableHead: any
let TableHeader: any
let TableRow: any
let Tabs: any
let TabsContent: any
let TabsList: any
let TabsTrigger: any
let Dialog: any
let DialogClose: any
let DialogContent: any
let DialogDescription: any
let DialogFooter: any
let DialogHeader: any
let DialogTitle: any
let DialogTrigger: any
let AlertDialog: any
let AlertDialogAction: any
let AlertDialogCancel: any
let AlertDialogContent: any
let AlertDialogDescription: any
let AlertDialogFooter: any
let AlertDialogHeader: any
let AlertDialogTitle: any
let AlertDialogTrigger: any
let Sheet: any
let SheetContent: any
let SheetDescription: any
let SheetFooter: any
let SheetHeader: any
let SheetTitle: any
let SheetTrigger: any
let Popover: any
let PopoverContent: any
let PopoverTrigger: any
let DropdownMenu: any
let DropdownMenuCheckboxItem: any
let DropdownMenuContent: any
let DropdownMenuItem: any
let DropdownMenuLabel: any
let DropdownMenuSeparator: any
let DropdownMenuTrigger: any
let Tooltip: any
let TooltipContent: any
let TooltipProvider: any
let TooltipTrigger: any
let SelectMenu: any
let Calendar: any
let DateRangePicker: any
let ConfirmProvider: any
let useConfirm: any
let InputGroup: any
let InputGroupAddon: any
let InputGroupInput: any

before(async () => {
  ;({ render, screen, fireEvent, cleanup } = await import('@testing-library/react'))
  ;(Button) = (await import('../src/components/ui/button')).Button
  ;(Input) = (await import('../src/components/ui/input')).Input
  ;(Textarea) = (await import('../src/components/ui/textarea')).Textarea
  ;(Label) = (await import('../src/components/ui/label')).Label
  ;(Badge) = (await import('../src/components/ui/badge')).Badge
  ;(Card) = (await import('../src/components/ui/card')).Card
  ;(CardContent) = (await import('../src/components/ui/card')).CardContent
  ;(CardDescription) = (await import('../src/components/ui/card')).CardDescription
  ;(CardFooter) = (await import('../src/components/ui/card')).CardFooter
  ;(CardHeader) = (await import('../src/components/ui/card')).CardHeader
  ;(CardTitle) = (await import('../src/components/ui/card')).CardTitle
  ;(Avatar) = (await import('../src/components/ui/avatar')).Avatar
  ;(AvatarFallback) = (await import('../src/components/ui/avatar')).AvatarFallback
  ;(Separator) = (await import('../src/components/ui/separator')).Separator
  ;(Skeleton) = (await import('../src/components/ui/skeleton')).Skeleton
  ;(Switch) = (await import('../src/components/ui/switch')).Switch
  ;(Checkbox) = (await import('../src/components/ui/checkbox')).Checkbox
  ;(RadioGroup) = (await import('../src/components/ui/radio-group')).RadioGroup
  ;(RadioGroupItem) = (await import('../src/components/ui/radio-group')).RadioGroupItem
  ;(Slider) = (await import('../src/components/ui/slider')).Slider
  ;(Table) = (await import('../src/components/ui/table')).Table
  ;(TableBody) = (await import('../src/components/ui/table')).TableBody
  ;(TableCell) = (await import('../src/components/ui/table')).TableCell
  ;(TableHead) = (await import('../src/components/ui/table')).TableHead
  ;(TableHeader) = (await import('../src/components/ui/table')).TableHeader
  ;(TableRow) = (await import('../src/components/ui/table')).TableRow
  ;(Tabs) = (await import('../src/components/ui/tabs')).Tabs
  ;(TabsContent) = (await import('../src/components/ui/tabs')).TabsContent
  ;(TabsList) = (await import('../src/components/ui/tabs')).TabsList
  ;(TabsTrigger) = (await import('../src/components/ui/tabs')).TabsTrigger
  ;(Dialog) = (await import('../src/components/ui/dialog')).Dialog
  ;(DialogClose) = (await import('../src/components/ui/dialog')).DialogClose
  ;(DialogContent) = (await import('../src/components/ui/dialog')).DialogContent
  ;(DialogDescription) = (await import('../src/components/ui/dialog')).DialogDescription
  ;(DialogFooter) = (await import('../src/components/ui/dialog')).DialogFooter
  ;(DialogHeader) = (await import('../src/components/ui/dialog')).DialogHeader
  ;(DialogTitle) = (await import('../src/components/ui/dialog')).DialogTitle
  ;(DialogTrigger) = (await import('../src/components/ui/dialog')).DialogTrigger
  ;(AlertDialog) = (await import('../src/components/ui/alert-dialog')).AlertDialog
  ;(AlertDialogAction) = (await import('../src/components/ui/alert-dialog')).AlertDialogAction
  ;(AlertDialogCancel) = (await import('../src/components/ui/alert-dialog')).AlertDialogCancel
  ;(AlertDialogContent) = (await import('../src/components/ui/alert-dialog')).AlertDialogContent
  ;(AlertDialogDescription) = (await import('../src/components/ui/alert-dialog')).AlertDialogDescription
  ;(AlertDialogFooter) = (await import('../src/components/ui/alert-dialog')).AlertDialogFooter
  ;(AlertDialogHeader) = (await import('../src/components/ui/alert-dialog')).AlertDialogHeader
  ;(AlertDialogTitle) = (await import('../src/components/ui/alert-dialog')).AlertDialogTitle
  ;(AlertDialogTrigger) = (await import('../src/components/ui/alert-dialog')).AlertDialogTrigger
  ;(Sheet) = (await import('../src/components/ui/sheet')).Sheet
  ;(SheetContent) = (await import('../src/components/ui/sheet')).SheetContent
  ;(SheetDescription) = (await import('../src/components/ui/sheet')).SheetDescription
  ;(SheetFooter) = (await import('../src/components/ui/sheet')).SheetFooter
  ;(SheetHeader) = (await import('../src/components/ui/sheet')).SheetHeader
  ;(SheetTitle) = (await import('../src/components/ui/sheet')).SheetTitle
  ;(SheetTrigger) = (await import('../src/components/ui/sheet')).SheetTrigger
  ;(Popover) = (await import('../src/components/ui/popover')).Popover
  ;(PopoverContent) = (await import('../src/components/ui/popover')).PopoverContent
  ;(PopoverTrigger) = (await import('../src/components/ui/popover')).PopoverTrigger
  ;(DropdownMenu) = (await import('../src/components/ui/dropdown-menu')).DropdownMenu
  ;(DropdownMenuCheckboxItem) = (await import('../src/components/ui/dropdown-menu')).DropdownMenuCheckboxItem
  ;(DropdownMenuContent) = (await import('../src/components/ui/dropdown-menu')).DropdownMenuContent
  ;(DropdownMenuItem) = (await import('../src/components/ui/dropdown-menu')).DropdownMenuItem
  ;(DropdownMenuLabel) = (await import('../src/components/ui/dropdown-menu')).DropdownMenuLabel
  ;(DropdownMenuSeparator) = (await import('../src/components/ui/dropdown-menu')).DropdownMenuSeparator
  ;(DropdownMenuTrigger) = (await import('../src/components/ui/dropdown-menu')).DropdownMenuTrigger
  ;(Tooltip) = (await import('../src/components/ui/tooltip')).Tooltip
  ;(TooltipContent) = (await import('../src/components/ui/tooltip')).TooltipContent
  ;(TooltipProvider) = (await import('../src/components/ui/tooltip')).TooltipProvider
  ;(TooltipTrigger) = (await import('../src/components/ui/tooltip')).TooltipTrigger
  ;(SelectMenu) = (await import('../src/components/ui/select-menu')).SelectMenu
  ;(Calendar) = (await import('../src/components/ui/calendar')).Calendar
  ;(DateRangePicker) = (await import('../src/components/ui/date-range-picker')).DateRangePicker
  ;(ConfirmProvider) = (await import('../src/components/ui/confirm-dialog')).ConfirmProvider
  ;(useConfirm) = (await import('../src/components/ui/confirm-dialog')).useConfirm
  ;(InputGroup) = (await import('../src/components/ui/input-group')).InputGroup
  ;(InputGroupAddon) = (await import('../src/components/ui/input-group')).InputGroupAddon
  ;(InputGroupInput) = (await import('../src/components/ui/input-group')).InputGroupInput
})


/**
 * Poll until `predicate` returns a truthy value, or give up.
 *
 * `waitFor` from Testing Library is avoided on purpose: it retries for a full
 * second and re-serialises the DOM on every attempt, which is slow under
 * jsdom and turns a genuine failure into a timeout.
 */
async function until<T>(predicate: () => T | null | undefined, label: string): Promise<T> {
  for (let attempt = 0; attempt < 60; attempt++) {
    const value = predicate()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`timed out waiting for ${label}`)
}

/* ----------------------------------------------------------------- tests */

test.afterEach(() => cleanup())

test('button renders the Watermelon markup and variants', () => {
  render(
    <Button variant="destructive" size="sm">
      Delete
    </Button>
  )
  const button = screen.getByRole('button', { name: 'Delete' })
  assert.equal(button.getAttribute('data-slot'), 'button')
  assert.equal(button.getAttribute('data-variant'), 'destructive')
  assert.equal(button.getAttribute('data-size'), 'sm')
  assert.match(button.className, /bg-destructive/)
})

test('input, textarea and label render', () => {
  render(
    <>
      <Label htmlFor="x">Name</Label>
      <Input id="x" defaultValue="Ada" />
      <Textarea placeholder="note" defaultValue="note" />
    </>
  )
  assert.ok(screen.getByLabelText('Name'))
  assert.equal((screen.getByLabelText('Name') as HTMLInputElement).value, 'Ada')
  assert.equal(
    (screen.getByPlaceholderText('note') as HTMLTextAreaElement).value,
    'note'
  )
})

test('input forwards its ref', () => {
  const ref = React.createRef<HTMLInputElement>()
  render(<Input ref={ref} />)
  assert.ok(ref.current instanceof dom.window.HTMLInputElement)
})

test('card composes its slots', () => {
  render(
    <Card>
      <CardHeader>
        <CardTitle>Title</CardTitle>
        <CardDescription>Description</CardDescription>
      </CardHeader>
      <CardContent>Body</CardContent>
      <CardFooter>Footer</CardFooter>
    </Card>
  )
  assert.ok(screen.getByText('Title'))
  assert.ok(screen.getByText('Description'))
  assert.ok(screen.getByText('Body'))
  assert.ok(screen.getByText('Footer'))
})

test('badge, avatar, separator and skeleton render', () => {
  render(
    <>
      <Badge variant="outline">New</Badge>
      <Avatar>
        <AvatarFallback>AL</AvatarFallback>
      </Avatar>
      <Separator />
      <Skeleton data-testid="sk" />
    </>
  )
  assert.ok(screen.getByText('New'))
  assert.ok(screen.getByText('AL'))
  assert.ok(screen.getByTestId('sk'))
})

test('switch toggles', () => {
  render(<Switch aria-label="toggle" />)
  const sw = screen.getByRole('switch', { name: 'toggle' })
  fireEvent.click(sw)
  assert.equal(sw.getAttribute('data-state'), 'checked')
})

test('radio group selects', () => {
  render(
    <RadioGroup defaultValue="a">
      <RadioGroupItem value="a" aria-label="a" />
      <RadioGroupItem value="b" aria-label="b" />
    </RadioGroup>
  )
  const b = screen.getByRole('radio', { name: 'b' })
  fireEvent.click(b)
  assert.equal(b.getAttribute('data-state'), 'checked')
})

test('table renders header and rows', () => {
  render(
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Lead</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>Ada</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  )
  assert.ok(screen.getByRole('columnheader', { name: 'Lead' }))
  assert.ok(screen.getByRole('cell', { name: 'Ada' }))
})

test('dialog opens and closes', async () => {
  render(
    <Dialog>
      <DialogTrigger>Open</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this lead?</DialogTitle>
          <DialogDescription>Cannot be undone.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose>Cancel</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
  fireEvent.click(screen.getByText('Open'))
  await until(() => screen.queryByText('Delete this lead?'), 'the dialog to open')
  assert.ok(screen.getByText('Cannot be undone.'))
  fireEvent.click(screen.getByText('Cancel'))
  await until(
    () => (screen.queryByText('Delete this lead?') ? null : true),
    'the dialog to close'
  )
})

test('alert dialog opens and closes', async () => {
  render(
    <AlertDialog>
      <AlertDialogTrigger>Open</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Are you sure?</AlertDialogTitle>
          <AlertDialogDescription>It applies now.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction>Continue</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
  fireEvent.click(screen.getByText('Open'))
  await until(() => screen.queryByText('Are you sure?'), 'the alert dialog to open')
  fireEvent.click(screen.getByText('Cancel'))
  await until(
    () => (screen.queryByText('Are you sure?') ? null : true),
    'the alert dialog to close'
  )
})

test('sheet opens', async () => {
  render(
    <Sheet>
      <SheetTrigger>Open</SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Notifications</SheetTitle>
          <SheetDescription>Recent activity.</SheetDescription>
        </SheetHeader>
        <SheetFooter>
          <Button>Mark read</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
  fireEvent.click(screen.getByText('Open'))
  await until(() => screen.queryByText('Notifications'), 'the sheet to open')
})

test('popover opens', async () => {
  render(
    <Popover>
      <PopoverTrigger>Open</PopoverTrigger>
      <PopoverContent>Three new leads replied.</PopoverContent>
    </Popover>
  )
  fireEvent.click(screen.getByText('Open'))
  await until(
    () => screen.queryByText('Three new leads replied.'),
    'the popover to open'
  )
})

test('dropdown menu opens and shows its items', async () => {
  render(
    <DropdownMenu>
      <DropdownMenuTrigger>Open</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>My account</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem>Profile</DropdownMenuItem>
        <DropdownMenuCheckboxItem>Show archived</DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
  fireEvent.keyDown(screen.getByText('Open'), { key: 'ArrowDown' })
  await until(() => screen.queryByText('My account'), 'the dropdown to open')
  assert.ok(screen.getByText('Profile'))
})

test('tooltip shows on hover', async () => {
  render(
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger>Hover me</TooltipTrigger>
        <TooltipContent>Tooltip content</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
  fireEvent.focus(screen.getByText('Hover me'))
  await until(() => screen.queryByText('Tooltip content'), 'the tooltip to show')
})

test('select menu renders options and reports a change', async () => {
  const changes: string[] = []
  render(
    <SelectMenu
      value="new"
      onChange={(v: string) => changes.push(v)}
      aria-label="Status"
      options={[
        { value: 'new', label: 'New', description: 'Just came in' },
        { value: 'won', label: 'Won' },
      ]}
    />
  )
  fireEvent.click(screen.getByRole('combobox'))
  await until(() => screen.queryByText('Just came in'), 'the select to open')
  // The trigger already shows the current value, so the option is matched by
  // its role rather than by its text.
  assert.ok(screen.getByRole('option', { name: /New/ }))
  fireEvent.click(screen.getByRole('option', { name: /Won/ }))
  await until(() => (changes.length ? true : null), 'the select to report a change')
  assert.deepEqual(changes, ['won'])
})

test('calendar renders a month of days', () => {
  const { container } = render(<Calendar mode="single" />)
  const buttons = container.querySelectorAll('button[data-day]')
  assert.ok(
    buttons.length >= 28,
    `expected a month of days, got ${buttons.length}`
  )
})

test('date range picker opens the calendar', async () => {
  render(<DateRangePicker onChange={() => {}} />)
  fireEvent.click(screen.getByLabelText('Filter by date range'))
  await until(
    () => (screen.queryAllByRole('gridcell').length > 0 ? true : null),
    'the calendar to open'
  )
})

test('tabs switch panels', async () => {
  render(
    <Tabs defaultValue="leads">
      <TabsList>
        <TabsTrigger value="leads">Leads</TabsTrigger>
        <TabsTrigger value="listings">Listings</TabsTrigger>
      </TabsList>
      <TabsContent value="leads">Leads panel</TabsContent>
      <TabsContent value="listings">Listings panel</TabsContent>
    </Tabs>
  )
  await until(() => screen.queryByText('Leads panel'), 'the first tab panel')
  fireEvent.click(screen.getByText('Listings'))
  await until(() => screen.queryByText('Listings panel'), 'the second tab panel')
})

test('confirm dialog resolves the promise', async () => {
  let result: boolean | null = null

  function Trigger() {
    const confirm = useConfirm()
    return (
      <Button
        onClick={async () => {
          result = await confirm({ title: 'Delete this lead?' })
        }}
      >
        Ask
      </Button>
    )
  }

  render(
    <ConfirmProvider>
      <Trigger />
    </ConfirmProvider>
  )

  fireEvent.click(screen.getByText('Ask'))
  await until(() => screen.queryByText('Delete this lead?'), 'the confirm dialog')
  fireEvent.click(screen.getByText('Continue'))
  await until(() => (result !== null ? true : null), 'the confirm dialog to resolve')
})

test('input group focuses the control when the addon is clicked', () => {
  render(
    <InputGroup>
      <InputGroupAddon data-testid="addon">@</InputGroupAddon>
      <InputGroupInput aria-label="handle" />
    </InputGroup>
  )
  const input = screen.getByLabelText('handle') as HTMLInputElement
  fireEvent.click(screen.getByTestId('addon'))
  assert.equal(document.activeElement, input)
})

test('slider renders a thumb', () => {
  const { container } = render(<Slider defaultValue={[30]} />)
  assert.ok(container.querySelector('span[role="slider"]'))
})
