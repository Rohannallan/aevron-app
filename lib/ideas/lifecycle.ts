/** Days until a pending-delete idea is permanently removed. */
export const PENDING_DELETE_GRACE_DAYS = 7

export function pendingDeleteCutoffIso(): string {
  const d = new Date()
  d.setDate(d.getDate() + PENDING_DELETE_GRACE_DAYS)
  return d.toISOString()
}

/** Active = not in pending-delete grace window (archived filter added when that ships). */
export function isActiveIdeaRow(row: { deletion_scheduled_at?: string | null }): boolean {
  return row.deletion_scheduled_at == null
}
