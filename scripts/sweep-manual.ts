import { config } from 'dotenv'
import { resolve } from 'path'

// Load .env.local before anything else
config({ path: resolve(process.cwd(), '.env.local') })

import { runConnector } from '../app/agents/connector'

async function main() {
  console.log('Starting manual sweep for your user...')
  const result = await runConnector((process.env.E2E_USER_ID ?? ''))
  console.log('Result:', JSON.stringify(result, null, 2))
}

main().catch(console.error)
