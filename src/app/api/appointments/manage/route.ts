import { NextResponse } from 'next/server'

function managementUnavailable() {
  return NextResponse.json(
    { error: 'Contact your agent to change or cancel this viewing.' },
    { status: 410 },
  )
}

export const DELETE = managementUnavailable
export const PATCH = managementUnavailable
