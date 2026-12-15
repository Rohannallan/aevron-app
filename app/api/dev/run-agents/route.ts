import { NextResponse } from 'next/server'
import { runConnector } from '@/app/agents/connector'
import { runDeveloper } from '@/app/agents/developer'

// PUBLIC ROUTE: development-only helper — returns 404 unless NODE_ENV === 'development'
export async function POST() {
  if (process.env.NODE_ENV !== 'development') {
    return NextResponse.json({ error: 'Not available' }, { status: 404 })
  }

  const userId = process.env.DEV_TEST_USER_ID?.trim()
  if (!userId) {
    return NextResponse.json(
      { error: 'DEV_TEST_USER_ID must be set to use this route' },
      { status: 500 }
    )
  }
  const connector = await runConnector(userId)
  const developer = await runDeveloper(userId)
  return NextResponse.json({ connector, developer })
}
