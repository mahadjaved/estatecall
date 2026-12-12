import { completeTaskSchema } from '@/lib/crm/work-contract'
import { submitWorkCommand } from '@/lib/crm/work-server'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return submitWorkCommand(request, completeTaskSchema, { command: 'task_complete', taskId: id })
}
