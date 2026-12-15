import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { resolveLayerActor } from '@/lib/layer/auth'
import { createLayerMcpServer } from '@/lib/layer/mcp'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

async function handle(request: Request): Promise<Response> {
  const actor = await resolveLayerActor(request)
  if (!actor.ok) {
    return Response.json({ error: actor.error }, { status: actor.status })
  }
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  const server = createLayerMcpServer(actor.supabase, actor.userId)
  await server.connect(transport)
  return transport.handleRequest(request)
}

export function GET(request: Request) {
  return handle(request)
}

export function POST(request: Request) {
  return handle(request)
}

export function DELETE(request: Request) {
  return handle(request)
}
