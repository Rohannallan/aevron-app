import type { PreferredLanguage } from '@/lib/language/reply-language'
import type { SettingsPageFormData } from '@/lib/data/bootstrap-settings-page'

export type SettingsSection =
  | 'profile'
  | 'voice'
  | 'preferences'
  | 'language'
  | 'import'
  | 'model'
  | 'access'
  | 'help'

export const SETTINGS_SECTIONS: { id: SettingsSection; label: string }[] = [
  { id: 'profile', label: 'Profile' },
  { id: 'voice', label: 'Voice' },
  { id: 'preferences', label: 'Preferences' },
  { id: 'language', label: 'Language' },
  { id: 'import', label: 'Import' },
  { id: 'model', label: 'Your model' },
  { id: 'access', label: 'Access' },
  { id: 'help', label: 'Help' },
]

export const DIRTY_SECTIONS = ['profile', 'voice', 'preferences', 'language'] as const
export type DirtySection = (typeof DIRTY_SECTIONS)[number]

export type SettingsDraft = SettingsPageFormData & {
  uploadedTexts: string[]
}

export type DirtyBySection = Record<DirtySection, boolean>

export function isSettingsSection(value: string | null): value is SettingsSection {
  return SETTINGS_SECTIONS.some((s) => s.id === value)
}

export function resolveSettingsSection(
  sectionParam: string | null,
  importParam: string | null
): SettingsSection {
  if (importParam === 'true') return 'import'
  if (isSettingsSection(sectionParam)) return sectionParam
  return 'profile'
}

export function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  const sa = [...a].sort()
  const sb = [...b].sort()
  return sa.every((v, i) => v === sb[i])
}

export type { PreferredLanguage, SettingsPageFormData }
