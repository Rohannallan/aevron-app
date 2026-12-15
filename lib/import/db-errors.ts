type SupabaseError = { code?: string; message?: string } | null

/** Map Supabase/PostgREST errors on import tables to actionable user messages. */
export function formatImportDbError(error: SupabaseError, fallback = 'Import failed'): string {
  if (!error?.message) return fallback

  const code = error.code ?? ''
  const msg = error.message

  // Table exists in Postgres but PostgREST hasn't reloaded its schema yet.
  if (code === 'PGRST205' || msg.includes('schema cache')) {
    return [
      'Supabase API schema is stale after running the migration.',
      "In the SQL editor run: NOTIFY pgrst, 'reload schema';",
      'Then retry the import.',
    ].join(' ')
  }

  // Table genuinely missing in this database.
  if (code === '42P01' || /relation .*import_sessions.* does not exist/i.test(msg)) {
    return [
      'import_sessions table not found in the database this app connects to.',
      'Run migration 044_import_tables.sql in the same Supabase project as your Vercel NEXT_PUBLIC_SUPABASE_URL.',
    ].join(' ')
  }

  if (code === '42501' || /row-level security/i.test(msg)) {
    return `Permission denied on import tables. ${msg}`
  }

  // Column missing — usually partial 044 apply before error_message was added.
  if (code === '42703' || /column .* does not exist/i.test(msg)) {
    return [
      msg,
      'Run migration 046_import_sessions_error_message.sql in Supabase,',
      "or: ALTER TABLE public.import_sessions ADD COLUMN IF NOT EXISTS error_message text;",
      "then: NOTIFY pgrst, 'reload schema';",
    ].join(' ')
  }

  return msg
}
