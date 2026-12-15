export async function trackFireAndForget(
  label: string,
  context: Record<string, unknown>,
  fn: () => Promise<unknown>
): Promise<void> {
  const t0 = Date.now()
  try {
    await fn()
    console.log(
      JSON.stringify({
        event: 'fire_and_forget',
        label,
        ok: true,
        duration_ms: Date.now() - t0,
        ...context,
      })
    )
  } catch (err) {
    console.error(
      JSON.stringify({
        event: 'fire_and_forget',
        label,
        ok: false,
        duration_ms: Date.now() - t0,
        error: err instanceof Error ? err.message : String(err),
        ...context,
      })
    )
  }
}
