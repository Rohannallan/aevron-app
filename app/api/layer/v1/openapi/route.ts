import { layerOpenApi } from '@/lib/layer/openapi'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// PUBLIC ROUTE: static OpenAPI document, no user data
export function GET() {
  return Response.json(layerOpenApi)
}
