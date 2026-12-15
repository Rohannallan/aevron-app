/**
 * Static check that every app/api route handler carries an auth signal:
 * supabase user auth, cron secret authorization, a layer access key, or an explicit
 * `// PUBLIC ROUTE: <reason>` marker documenting why it is public.
 * npm run verify:api-auth
 */
import { readFileSync, readdirSync, statSync } from 'fs'
import { join, relative } from 'path'

const HANDLER_RE = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b/g
const REEXPORT_RE = /export\s*\{\s*(GET|POST|PUT|PATCH|DELETE)\s*\}\s*from\s*'@\/([^']+)'/
const PUBLIC_MARKER_RE = /\/\/ PUBLIC ROUTE:\s*\S/

function findRouteFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      findRouteFiles(path, out)
    } else if (name === 'route.ts') {
      out.push(path)
    }
  }
  return out
}

function authSignal(src: string): string | null {
  if (src.includes('auth.getUser(')) return 'auth.getUser'
  if (src.includes('authorizeCronRequest(')) return 'authorizeCronRequest'
  if (src.includes('resolveLayerActor(') || src.includes('respondWithLayer(')) return 'layer access key'
  if (PUBLIC_MARKER_RE.test(src)) return 'PUBLIC ROUTE marker'
  return null
}

function run() {
  const apiRoot = join(process.cwd(), 'app', 'api')
  const files = findRouteFiles(apiRoot).sort()
  if (files.length === 0) throw new Error(`no route.ts files found under ${apiRoot}`)

  let failures = 0

  for (const file of files) {
    const rel = relative(process.cwd(), file)
    let src = readFileSync(file, 'utf8')
    // An alias is only as protected as the route it re-exports.
    const alias = REEXPORT_RE.exec(src)
    if (alias) src = readFileSync(join(process.cwd(), `${alias[2]}.ts`), 'utf8')
    const handlers = [...src.matchAll(HANDLER_RE)].map((m) => m[1])

    if (handlers.length === 0) {
      failures++
      console.error(`FAIL ${rel} — no exported HTTP method handlers found`)
      continue
    }

    const signal = authSignal(src)
    if (signal) {
      console.log(`PASS ${rel} [${handlers.join(', ')}] via ${signal}`)
    } else {
      failures++
      console.error(
        `FAIL ${rel} [${handlers.join(', ')}] — no auth.getUser(), no authorizeCronRequest(), ` +
          'and no "// PUBLIC ROUTE: <reason>" marker'
      )
    }
  }

  if (failures > 0) {
    console.error(`\nverify-api-auth: ${failures} of ${files.length} route file(s) failed.`)
    process.exit(1)
  }
  console.log(`\nverify-api-auth: all ${files.length} route files covered.`)
}

run()
