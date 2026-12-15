export function extractFirstName(email: string | null | undefined): string {
  if (!email) return 'there'
  const prefix = email.split('@')[0]
  const parts = prefix.split(/[._\-0-9]+/).filter(Boolean)
  const first = parts[0] ?? prefix
  if (first.length <= 1) return 'there'
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase()
}
