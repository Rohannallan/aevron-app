/**
 * Guards that keep Thought Library / graph from hanging on skeleton forever.
 * Auth wait is separate (10s); these cover hung DB fetches and stuck idle/loading.
 */

/** Max time for client `bootstrapApp` before we clear to ready/error. */
export const BOOTSTRAP_FETCH_TIMEOUT_MS = 25_000

/** If loadState stays idle/loading this long, force recovery. */
export const LOAD_STATE_WATCHDOG_MS = 12_000

/** Delay between silent edge-repair retries (attempt n uses n * this). */
export const EDGE_RETRY_BASE_DELAY_MS = 900

export class BootstrapTimeoutError extends Error {
  constructor(ms = BOOTSTRAP_FETCH_TIMEOUT_MS) {
    super(`Bootstrap timed out after ${ms}ms`)
    this.name = 'BootstrapTimeoutError'
  }
}

/** Race a promise against a timeout; rejects with BootstrapTimeoutError. */
export function withBootstrapTimeout<T>(
  promise: Promise<T>,
  ms = BOOTSTRAP_FETCH_TIMEOUT_MS
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new BootstrapTimeoutError(ms)), ms)
    promise.then(
      value => {
        clearTimeout(timer)
        resolve(value)
      },
      err => {
        clearTimeout(timer)
        reject(err)
      }
    )
  })
}
