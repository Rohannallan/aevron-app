/** @deprecated Use /api/extract-expression-sample — kept as compatibility alias. */
// Route segment config must be declared in this file (Next.js cannot parse re-exports).
export const runtime = 'nodejs'
export const maxDuration = 300

export { POST } from '@/app/api/extract-expression-sample/route'
