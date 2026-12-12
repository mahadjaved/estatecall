import { editTaskSchema } from '@/lib/crm/work-contract'
import { submitWorkCommand } from '@/lib/crm/work-server'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return submitWorkCommand(request, editTaskSchema, { taskId: id })
}
