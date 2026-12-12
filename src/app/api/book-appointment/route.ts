import { bookPublic } from '@/lib/crm/booking/public'

export function POST(request: Request) {
  return bookPublic(request, 'website')
}
