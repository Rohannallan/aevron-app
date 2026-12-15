export type PageLoadState = 'idle' | 'loading' | 'ready' | 'error'

export type BootstrapOptions = {
  /** When true, keep showing existing rows and do not set `loading` (background refresh). */
  silent?: boolean
}
