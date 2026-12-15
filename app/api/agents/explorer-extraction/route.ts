import { waitUntil } from '@vercel/functions'
import { NextResponse } from 'next/server'
import { authorizeCronRequest } from '@/lib/agents/cron-auth'
import { runExplorerExtractionJobs } from '@/lib/exploration/extraction-jobs'

export const maxDuration = 300

export async function POST(request: Request) {
  const denied = authorizeCronRequest(request)
  if (denied) return denied
  // pg_net receives a quick acknowledgement; persisted leases recover runtime loss.
  waitUntil(runExplorerExtractionJobs().catch(() => {
    console.error('[explorer-extraction] worker dispatch failed')
  }))
  return NextResponse.json({ accepted: true }, { status: 202 })
}
