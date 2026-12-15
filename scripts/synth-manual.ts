import { config } from 'dotenv'
config({ path: '.env.local' })

import { runSynthesiser } from '../app/agents/synthesiser'

const userId = process.argv[2] ?? (process.env.E2E_USER_ID ?? '')

async function main() {
  console.log(`Starting manual synthesis sweep for user ${userId}...`)
  const result = await runSynthesiser(userId)
  console.log('Result:', JSON.stringify(result, null, 2))
}

main().catch(console.error)
