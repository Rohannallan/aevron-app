// Deprecated alias — forwards to analyze-expression-style.
// Accepts legacy body.writing_samples and new body.expression_samples.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'

serve(async (req) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  if (!supabaseUrl) {
    return new Response(JSON.stringify({ ok: false, error: 'SUPABASE_URL missing' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  let bodyText = await req.text()
  try {
    const parsed = JSON.parse(bodyText || '{}') as Record<string, unknown>
    if (parsed.expression_samples == null && parsed.writing_samples != null) {
      parsed.expression_samples = parsed.writing_samples
    }
    bodyText = JSON.stringify(parsed)
  } catch {
    // forward raw body
  }

  const url = `${supabaseUrl}/functions/v1/analyze-expression-style`
  const headers = new Headers(req.headers)
  headers.delete('host')
  headers.delete('content-length')
  headers.set('content-type', 'application/json')

  const res = await fetch(url, {
    method: req.method,
    headers,
    body: bodyText,
  })

  return new Response(await res.arrayBuffer(), {
    status: res.status,
    headers: res.headers,
  })
})
