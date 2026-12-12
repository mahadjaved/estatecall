'use client'

import { useId } from 'react'
import { Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { SelectMenu } from '@/components/ui/select-menu'
import { APPOINTMENT_STATUSES, type Appointment } from '../appointments/columns'

const OPEN_STATUSES = ['pending', 'scheduled', 'confirmed']
const CLOSED_STATUSES = ['completed', 'cancelled', 'no_show']
const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'open', label: 'Open' },
  ...APPOINTMENT_STATUSES.map((status) => ({
    value: status,
    label: status === 'no_show' ? 'No-show' : status.charAt(0).toUpperCase() + status.slice(1),
  })),
]

const ASSIGNMENT_OPTIONS = [
  { value: 'all', label: 'All assignees' },
  { value: 'mine', label: 'Assigned to me' },
  { value: 'unassigned', label: 'Unassigned' },
]

export type Filters = {
  status: string
  assignment: string
  search: string
}

export const DEFAULT_FILTERS: Filters = { status: 'all', assignment: 'all', search: '' }

export function matchesFilters(appointment: Appointment, filters: Filters, userId: string | null) {
  if (filters.status === 'open' && !OPEN_STATUSES.includes(appointment.status)) return false
  if (filters.status !== 'all' && filters.status !== 'open' && appointment.status !== filters.status) return false
  if (filters.assignment === 'mine' && (!userId || appointment.assigned_to !== userId)) return false
  if (filters.assignment === 'unassigned' && appointment.assigned_to) return false

  const term = filters.search.trim().toLocaleLowerCase()
  return !term || [appointment.lead_name, appointment.lead_email, appointment.lead_phone, appointment.notes]
    .some((field) => field?.toLocaleLowerCase().includes(term))
}

export function CalendarFilters({ value, onChange, upcoming, canFilterMine }: {
  value: Filters
  onChange: (value: Filters) => void
  upcoming: boolean
  canFilterMine: boolean
}) {
  const id = useId()
  const statusOptions = upcoming
    ? STATUS_OPTIONS.filter((option) => !CLOSED_STATUSES.includes(option.value))
    : STATUS_OPTIONS
  const assignments = ASSIGNMENT_OPTIONS.filter((option) => canFilterMine || option.value !== 'mine')
  const hasFilters = value.status !== 'all' || value.assignment !== 'all' || value.search !== ''

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor={id + '-search'}>Search viewings</Label>
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id={id + '-search'}
            type="search"
            className="h-9 pl-8"
            placeholder="Name, phone, or notes"
            value={value.search}
            onChange={(event) => onChange({ ...value, search: event.target.value })}
          />
        </div>
      </div>

      <div className="space-y-2">
        <h3 id={id + '-status'} className="text-sm font-medium">Status</h3>
        <RadioGroup
          aria-labelledby={id + '-status'}
          value={value.status}
          onValueChange={(status) => onChange({ ...value, status })}
          className="gap-0.5"
        >
          {statusOptions.map((option) => {
            const optionId = id + '-' + option.value
            return (
              <div key={option.value} className="flex items-center rounded-md px-2 hover:bg-muted">
                <RadioGroupItem id={optionId} value={option.value} />
                <Label htmlFor={optionId} className="min-w-0 flex-1 cursor-pointer py-2 pl-2 font-normal">
                  {option.label}
                </Label>
              </div>
            )
          })}
        </RadioGroup>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium">Assignment</h3>
        <SelectMenu
          aria-label="Assignment"
          className="w-full"
          value={value.assignment}
          options={assignments}
          onChange={(assignment) => onChange({ ...value, assignment })}
        />
      </div>

      <Button variant="outline" size="sm" className="w-full" disabled={!hasFilters} onClick={() => onChange(DEFAULT_FILTERS)}>
        Reset filters
      </Button>
    </div>
  )
}
