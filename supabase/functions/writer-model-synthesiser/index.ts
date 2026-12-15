// Deprecated alias — forwards to thinker-model-synthesiser.
// Keep deployed until cron and callers are fully migrated.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'

serve(async (req) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  if (!supabaseUrl) {
    return new Response(JSON.stringify({ ok: false, error: 'SUPABASE_URL missing' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const url = `${supabaseUrl}/functions/v1/thinker-model-synthesiser`
  const headers = new Headers(req.headers)
  headers.delete('host')
  headers.delete('content-length')

  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer()
  const res = await fetch(url, {
    method: req.method,
    headers,
    body,
  })

  return new Response(await res.arrayBuffer(), {
    status: res.status,
    headers: res.headers,
  })
})
