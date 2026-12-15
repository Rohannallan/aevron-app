/**
 * Backfill threads.working_question from ordered captures (migration 097+).
 *
 * Dry-run by default — pass --apply to write.
 *
 *   npx tsx scripts/backfill-thread-working-questions.ts
 *   npx tsx scripts/backfill-thread-working-questions.ts --apply
 *   npx tsx scripts/backfill-thread-working-questions.ts --apply --user-id=<uuid>
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { runWorkingQuestionBackfill } from '../lib/threads/backfill-working-questions'

config({ path: '.env.local' })

function argValue(prefix: string): string | null {
  const hit = process.argv.find((a) => a.startsWith(`${prefix}=`))
  return hit ? hit.slice(prefix.length + 1) : null
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY required')
  }

  const apply = process.argv.includes('--apply')
  const userId = argValue('--user-id')

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { error: schemaErr } = await supabase
    .from('threads')
    .select('working_question')
    .limit(1)
  if (schemaErr?.message?.includes('working_question')) {
    throw new Error('Migration 097 not applied — run supabase db push first')
  }

  const result = await runWorkingQuestionBackfill({
    supabase,
    userId: userId ?? undefined,
    apply,
  })

  console.log(
    `[backfill-thread-working-questions] mode=${apply ? 'apply' : 'dry-run'} scanned=${result.scanned} would_update=${result.updated} skipped=${result.skipped}`
  )

  if (result.review.length) {
    console.log(`[backfill] manual review (${result.review.length} — live_question low overlap):`)
    for (const row of result.review.slice(0, 20)) {
      console.log(`  - ${row.threadId} "${row.title}": ${row.live_question.slice(0, 80)}`)
    }
    if (result.review.length > 20) {
      console.log(`  … and ${result.review.length - 20} more`)
    }
  }

  if (apply && result.applied.length) {
    console.log(`[backfill] applied ${result.applied.length} updates`)
    for (const row of result.applied.slice(0, 10)) {
      console.log(`  - ${row.threadId}: ${row.working_question.slice(0, 80)}`)
    }
  } else if (!apply && result.updated) {
    console.log('[backfill] re-run with --apply to persist updates')
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
