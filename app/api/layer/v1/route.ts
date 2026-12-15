import { LAYER_PATHS } from '@/lib/layer/plugin'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// PUBLIC ROUTE: static description of the access layer, no user data
/** Public entry. One key opens the MCP server, the connector, and the plugin. */
export function GET() {
  return Response.json({
    product: 'Aevron',
    kind: 'layer',
    auth: 'Authorization: Bearer aev_…',
    reads: ['search', 'capture', 'neighborhood', 'profile'],
    writes: ['save'],
    withheld: ['explorer', 'synthesis'],
    mcp: LAYER_PATHS.mcp,
    connector: LAYER_PATHS.connector,
    openapi: LAYER_PATHS.openapi,
    plugin: LAYER_PATHS.plugin,
  })
}
