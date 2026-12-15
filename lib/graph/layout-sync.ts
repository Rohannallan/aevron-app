import type { LayoutSnapshot, LayoutWrite, Position, Camera } from './layout'

/** One coordinator per mounted map. Only deliberate gestures enqueue writes. */
export class GraphLayoutSync {
  snapshot: LayoutSnapshot | null = null
  status = 'loading'
  private pending = new Map<string, Position | Camera>()
  private listeners = new Set<() => void>()
  private saving = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private disposed = false
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  getStatus = () => this.status
  private emit(status: string) { this.status = status; this.listeners.forEach((listener) => listener()) }
  async load() {
    this.disposed = false
    if (this.saving) return
    try {
      const response = await fetch('/api/graph/layout', { cache: 'no-store' })
      if (!response.ok) throw new Error('Layout unavailable')
      const snapshot = await response.json() as LayoutSnapshot
      if (this.disposed) return
      if (this.snapshot && snapshot.epoch < this.snapshot.epoch) return
      if (this.snapshot?.epoch === snapshot.epoch) {
        const items = new Map(this.snapshot.items.map((item) => [item.key, item]))
        for (const item of snapshot.items) if (item.version >= (items.get(item.key)?.version ?? 0)) items.set(item.key, item)
        snapshot.items = [...items.values()]
      }
      if (this.snapshot && this.snapshot.epoch !== snapshot.epoch) this.pending.clear()
      this.snapshot = snapshot
      this.emit(this.pending.size ? 'saving' : 'saved')
      void this.flush()
    } catch { if (!this.disposed) { this.emit('offline'); this.retry() } }
  }
  queue(key: string, position: Position | Camera) {
    this.pending.set(key, position)
    this.emit('saving')
    void this.flush()
  }
  hasPending(key: string) { return this.pending.has(key) }
  forEachPendingPosition(fn: (key: string, position: Position) => void) {
    for (const [key, position] of this.pending) if (key !== 'camera') fn(key, position)
  }
  private retry() {
    if (this.timer || this.disposed) return
    this.timer = setTimeout(() => { this.timer = null; void (this.snapshot ? this.flush() : this.load()) }, 5000)
  }
  private async flush() {
    if (this.saving || !this.snapshot || this.disposed) return
    this.saving = true
    try {
      for (const [key, position] of this.pending) {
        const write: LayoutWrite = { ...position, key, epoch: this.snapshot.epoch,
          version: this.snapshot.items.find((item) => item.key === key)?.version ?? 0 }
        const response = await fetch('/api/graph/layout', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(write) })
        if (!response.ok && response.status !== 409) throw new Error('Save unavailable')
        const snapshot = await response.json() as LayoutSnapshot
        if (this.disposed) return
        if (response.status === 409) {
          if (snapshot.epoch !== this.snapshot.epoch) this.pending.clear()
          else this.pending.delete(key)
          this.snapshot = snapshot
          this.emit('conflict')
          return
        }
        this.snapshot = snapshot
        if (this.pending.get(key) === position) this.pending.delete(key)
        this.emit(this.pending.size ? 'saving' : 'saved')
      }
    } catch { this.emit('offline'); this.retry() }
    finally { this.saving = false }
  }
  async reset(): Promise<boolean> {
    if (!this.snapshot || this.saving) return false
    this.saving = true
    try {
      const response = await fetch('/api/graph/layout', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ epoch: this.snapshot.epoch }) })
      if (!response.ok && response.status !== 409) throw new Error('Reset unavailable')
      this.snapshot = await response.json() as LayoutSnapshot
      this.pending.clear()
      this.emit(response.ok ? 'saved' : 'conflict')
      return response.ok
    } catch { this.emit('offline'); return false }
    finally { this.saving = false }
  }
  dispose() { this.disposed = true; if (this.timer) clearTimeout(this.timer); this.listeners.clear() }
}
