import { staffBooking } from '@/lib/crm/booking/staff'

export function POST(request: Request) {
  return staffBooking(request, undefined, true)
}
