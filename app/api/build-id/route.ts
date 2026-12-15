import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

/** Current deployment identifier — compared client-side to detect stale tabs after Vercel deploys. */
// PUBLIC ROUTE: serves only the current build id (no user data) so any tab can detect stale deploys
export async function GET() {
  const buildId =
    process.env.NEXT_PUBLIC_BUILD_ID ??
    process.env.VERCEL_GIT_COMMIT_SHA ??
    process.env.VERCEL_DEPLOYMENT_ID ??
    'dev'

  return NextResponse.json(
    { buildId },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    }
  )
}
