import { runDeveloper } from '../app/agents/developer'

async function main() {
  console.log('Starting manual developer sweep...')
  const result = await runDeveloper((process.env.E2E_USER_ID ?? ''))
  console.log('Result:', JSON.stringify(result, null, 2))
}

main().catch(console.error)
