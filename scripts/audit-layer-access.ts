/**
 * Layer access: token matching, and the routes stay bound to the resolved user.
 *
 *   npx tsx scripts/audit-layer-access.ts
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createLayerMcpServer } from '../lib/layer/mcp'
import { layerOpenApi } from '../lib/layer/openapi'
import { LAYER_PATHS, readPluginCommand } from '../lib/layer/plugin'
import {
  generateLayerToken,
  hashLayerToken,
  isLayerTokenShape,
  matchActiveLayerToken,
  normalizeLayerLabel,
  type LayerTokenRecord,
} from '../lib/layer/token'

type Case = { name: string; pass: boolean }
const cases: Case[] = []

function check(name: string, pass: boolean) {
  cases.push({ name, pass })
  if (!pass) console.error(`FAIL  ${name}`)
  else console.log(`ok    ${name}`)
}

function file(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf8')
}

const tokenA = generateLayerToken()
const tokenB = generateLayerToken()
check('a token has the aev_ shape', isLayerTokenShape(tokenA) && isLayerTokenShape(tokenB))
check('the hash is not the token', hashLayerToken(tokenA) !== tokenA && hashLayerToken(tokenA).length === 64)
check('the same token hashes the same way', hashLayerToken(tokenA) === hashLayerToken(tokenA))
check('a stored hash is not accepted as a bearer', !isLayerTokenShape(hashLayerToken(tokenA)))

const rows: LayerTokenRecord[] = [
  { id: 'row-a', user_id: 'user-a', token_hash: hashLayerToken(tokenA), revoked_at: null },
  { id: 'row-b', user_id: 'user-b', token_hash: hashLayerToken(tokenB), revoked_at: null },
  {
    id: 'row-dead',
    user_id: 'user-a',
    token_hash: hashLayerToken(generateLayerToken()),
    revoked_at: '2026-12-07T00:00:00.000Z',
  },
]
const matched = matchActiveLayerToken(rows, tokenA)
check('token A resolves to user A', matched?.user_id === 'user-a' && matched.id === 'row-a')
check('token A does not resolve to user B', matchActiveLayerToken(rows, tokenA)?.user_id !== 'user-b')
check('token B resolves to user B', matchActiveLayerToken(rows, tokenB)?.user_id === 'user-b')
check('an unknown token does not resolve', matchActiveLayerToken(rows, 'aev_' + 'a'.repeat(43)) == null)

const dead = rows[2]
const deadPlain = generateLayerToken()
rows.push({ id: 'revoked-live-shape', user_id: 'user-a', token_hash: hashLayerToken(deadPlain), revoked_at: dead.revoked_at })
check('a revoked secret does not resolve', matchActiveLayerToken(rows, deadPlain) == null)
check('an empty label becomes Access key', normalizeLayerLabel('   ') === 'Access key')
check('a label is trimmed and capped', normalizeLayerLabel(`  ${'x'.repeat(90)}  `).length === 80)

const auth = file('lib/layer/auth.ts')
check('bearer lookup requires a live hash', auth.includes(".eq('token_hash', hash)") && auth.includes(".is('revoked_at', null)"))
check('a bearer does not fall through when the header is present', auth.includes("presented === 'malformed'"))

const http = file('lib/layer/http.ts')
check('the read uses the resolved user id', http.includes('load(actor.supabase, actor.userId)'))

for (const route of [
  'app/api/layer/v1/search/route.ts',
  'app/api/layer/v1/profile/route.ts',
  'app/api/layer/v1/captures/[id]/route.ts',
  'app/api/layer/v1/captures/[id]/neighborhood/route.ts',
]) {
  const source = file(route)
  check(`${route} does not take a user id from the query`, !source.includes("searchParams.get('user") && !source.includes('user_id'))
}

const mcp = file('lib/layer/mcp.ts')
for (const tool of ['aevron_search', 'aevron_capture', 'aevron_neighborhood', 'aevron_profile', 'aevron_save']) {
  check(`MCP registers ${tool}`, mcp.includes(`'${tool}'`))
}
check('MCP closes over the resolved user', mcp.includes('readLayer(supabase, userId'))
const server = createLayerMcpServer({} as never, 'user-a')
check('MCP server constructs', server != null)

const spec = JSON.stringify(layerOpenApi)
check('the spec documents the four reads', ['/api/layer/v1/search', '/api/layer/v1/profile', '/api/layer/v1/captures/{id}', 'neighborhood'].every((part) => spec.includes(part)))

check('a plugin connect message accepts a real key', readPluginCommand({ type: 'aevron:connect', token: tokenA })?.type === 'connect')
check('a plugin message cannot smuggle a capture dump', readPluginCommand({ type: 'aevron:captures', captures: [] }) == null)
check('a plugin can be told to save a note', readPluginCommand({ type: 'aevron:save', text: 'hello' })?.type === 'save')
check('the connector accepts a capture write', file('app/api/layer/v1/captures/route.ts').includes('saveLayerCapture'))
check(
  'the three doors share one path map',
  LAYER_PATHS.mcp === '/api/layer/mcp' && LAYER_PATHS.connector === '/api/layer/v1' && LAYER_PATHS.plugin === '/layer/embed'
)
const embed = file('app/layer/embed/LayerEmbed.tsx')
check('the plugin does not post captures to the host page', !embed.includes("type: 'aevron:captures'") && !embed.includes('postMessage(read'))
const discovery = file('app/api/layer/v1/route.ts')
check('the connector entry names MCP and the plugin', discovery.includes('LAYER_PATHS.mcp') && discovery.includes('LAYER_PATHS.plugin'))

const migration = file('supabase/migrations/20261207123000_layer_tokens.sql')
check('tokens are forced behind row security', migration.includes('force row level security'))
check('anon cannot read tokens', migration.includes('revoke all on public.layer_tokens from public, anon'))
check('a user can only touch their own token', migration.includes('(select auth.uid()) = user_id'))

const failed = cases.filter((row) => !row.pass)
console.log(`\n${cases.length - failed.length}/${cases.length} passed`)
if (failed.length > 0) process.exit(1)
