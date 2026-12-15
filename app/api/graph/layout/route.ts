import { createClient } from '@/lib/supabase/server'
import { validLayoutWrite } from '@/lib/graph/layout'

export async function GET() {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const { data, error } = await db.rpc('read_graph_layout')
  if (error) return Response.json({ error: 'Layout unavailable' }, { status: 503 })
  return Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function PATCH(request: Request) {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json().catch(() => null)
  if (!validLayoutWrite(body)) return Response.json({ error: 'Invalid layout' }, { status: 400 })
  const { data, error } = await db.rpc('write_graph_layout', { p_write: body, p_reset: false })
  if (error) return Response.json({ error: 'Layout could not be saved' }, { status: error.code === '42501' ? 403 : 503 })
  return Response.json(data, { status: data.conflict ? 409 : 200 })
}

export async function DELETE(request: Request) {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json().catch(() => null)
  if (!body || Object.keys(body).length !== 1 || !Number.isSafeInteger(body.epoch) || body.epoch < 0) return Response.json({ error: 'Invalid reset' }, { status: 400 })
  const { data, error } = await db.rpc('write_graph_layout', { p_write: body, p_reset: true })
  if (error) return Response.json({ error: 'Layout could not be reset' }, { status: 503 })
  return Response.json(data, { status: data.conflict ? 409 : 200 })
}
