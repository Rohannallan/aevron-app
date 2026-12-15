'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { saveAllSettings } from '@/app/actions/settings'
import { submitExpressionSamples, clearExpressionSamples } from '@/app/actions/profile'
import { persistReturningUserName } from '@/lib/utils/returning-user'
import type { SettingsPageFormData } from '@/lib/data/bootstrap-settings-page'
import type { PreferredLanguage } from '@/lib/language/reply-language'
import {
  arraysEqual,
  type DirtyBySection,
  type SettingsDraft,
} from './settings-types'

function toDraft(initial: SettingsPageFormData): SettingsDraft {
  return {
    ...initial,
    primaryDomain: initial.primaryDomain ?? '',
    preferredLanguage: initial.preferredLanguage ?? 'en',
    uploadedTexts: [],
  }
}

function profileDirty(draft: SettingsDraft, saved: SettingsDraft): boolean {
  return draft.displayName !== saved.displayName
}

function voiceDirty(draft: SettingsDraft, saved: SettingsDraft): boolean {
  return (
    draft.writingSamples !== saved.writingSamples || draft.uploadedTexts.length > 0
  )
}

function preferencesDirty(draft: SettingsDraft, saved: SettingsDraft): boolean {
  return (
    !arraysEqual(draft.persona, saved.persona) ||
    (draft.primaryDomain ?? '') !== (saved.primaryDomain ?? '') ||
    !arraysEqual(draft.outputType, saved.outputType) ||
    !arraysEqual(draft.thinkingPhase, saved.thinkingPhase) ||
    !arraysEqual(draft.depthPreference, saved.depthPreference) ||
    !arraysEqual(draft.evidencePreference, saved.evidencePreference)
  )
}

function languageDirty(draft: SettingsDraft, saved: SettingsDraft): boolean {
  return draft.preferredLanguage !== saved.preferredLanguage
}

export function useSettingsDraft(initialData: SettingsPageFormData) {
  const router = useRouter()
  const [draft, setDraft] = useState<SettingsDraft>(() => toDraft(initialData))
  const [lastSaved, setLastSaved] = useState<SettingsDraft>(() => toDraft(initialData))
  const [uploadResetKey, setUploadResetKey] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const initialKey = useRef(JSON.stringify(initialData))

  useEffect(() => {
    const key = JSON.stringify(initialData)
    if (key === initialKey.current) return
    initialKey.current = key
    const next = toDraft(initialData)
    setDraft(next)
    setLastSaved(next)
    setUploadResetKey((k) => k + 1)
    setError(null)
    setStatusMessage(null)
  }, [initialData])

  const dirtyBySection: DirtyBySection = useMemo(
    () => ({
      profile: profileDirty(draft, lastSaved),
      voice: voiceDirty(draft, lastSaved),
      preferences: preferencesDirty(draft, lastSaved),
      language: languageDirty(draft, lastSaved),
    }),
    [draft, lastSaved]
  )

  const isDirty = Object.values(dirtyBySection).some(Boolean)

  const patch = useCallback((partial: Partial<SettingsDraft>) => {
    setDraft((prev) => ({ ...prev, ...partial }))
    setStatusMessage(null)
    setError(null)
  }, [])

  const setDisplayName = useCallback(
    (displayName: string) => patch({ displayName }),
    [patch]
  )
  const setWritingSamples = useCallback(
    (writingSamples: string) => patch({ writingSamples }),
    [patch]
  )
  const setUploadedTexts = useCallback((uploadedTexts: string[]) => {
    setDraft((prev) => ({ ...prev, uploadedTexts }))
    setStatusMessage(null)
    setError(null)
  }, [])
  const setPersona = useCallback((persona: string[]) => patch({ persona }), [patch])
  const setPrimaryDomain = useCallback(
    (primaryDomain: string) => patch({ primaryDomain }),
    [patch]
  )
  const setOutputType = useCallback(
    (outputType: string[]) => patch({ outputType }),
    [patch]
  )
  const setThinkingPhase = useCallback(
    (thinkingPhase: string[]) => patch({ thinkingPhase }),
    [patch]
  )
  const setDepthPreference = useCallback(
    (depthPreference: string[]) => patch({ depthPreference }),
    [patch]
  )
  const setEvidencePreference = useCallback(
    (evidencePreference: string[]) => patch({ evidencePreference }),
    [patch]
  )
  const setPreferredLanguage = useCallback(
    (preferredLanguage: PreferredLanguage) => patch({ preferredLanguage }),
    [patch]
  )

  const discard = useCallback(() => {
    setDraft({ ...lastSaved, uploadedTexts: [] })
    setUploadResetKey((k) => k + 1)
    setError(null)
    setStatusMessage(null)
  }, [lastSaved])

  const save = useCallback(async () => {
    setSaving(true)
    setError(null)
    setStatusMessage(null)

    const voiceWasDirty = voiceDirty(draft, lastSaved)

    const formData = new FormData()
    formData.set('display_name', draft.displayName)
    formData.set('persona', JSON.stringify(draft.persona))
    formData.set('primary_domain', draft.primaryDomain ?? '')
    formData.set('output_type', JSON.stringify(draft.outputType))
    formData.set('thinking_phase', JSON.stringify(draft.thinkingPhase))
    formData.set('depth_preference', JSON.stringify(draft.depthPreference))
    formData.set('evidence_preference', JSON.stringify(draft.evidencePreference))
    formData.set('preferred_language', draft.preferredLanguage)

    const settingsResult = await saveAllSettings(null, formData)
    if (settingsResult.error) {
      setError(settingsResult.error)
      setSaving(false)
      return
    }

    const textareaTrimmed = draft.writingSamples.trim()
    if (voiceWasDirty && (textareaTrimmed || draft.uploadedTexts.length > 0)) {
      const combined = [
        ...(textareaTrimmed ? [textareaTrimmed] : []),
        ...draft.uploadedTexts,
      ]
      const samplesResult = await submitExpressionSamples(combined)
      if (samplesResult?.error) {
        setError(samplesResult.error)
        setSaving(false)
        return
      }
    }

    const nextSaved: SettingsDraft = {
      ...draft,
      uploadedTexts: [],
    }
    setDraft(nextSaved)
    setLastSaved(nextSaved)
    setUploadResetKey((k) => k + 1)

    if (settingsResult.displayName) {
      persistReturningUserName(settingsResult.displayName)
    }
    router.refresh()

    setStatusMessage(
      voiceWasDirty && (textareaTrimmed || draft.uploadedTexts.length > 0)
        ? 'Saved. Aevron is analyzing your thinking samples to update your style fingerprint.'
        : 'Saved.'
    )
    setSaving(false)
  }, [draft, lastSaved, router])

  const clearVoiceDraft = useCallback(() => {
    setDraft((prev) => ({ ...prev, writingSamples: '', uploadedTexts: [] }))
    setLastSaved((prev) => ({ ...prev, writingSamples: '', uploadedTexts: [] }))
    setUploadResetKey((k) => k + 1)
  }, [])

  const clearSamples = useCallback(async () => {
    const confirmed = window.confirm(
      'This deletes your voice samples, style fingerprint, and linguistic profile. Are you sure?'
    )
    if (!confirmed) return

    const result = await clearExpressionSamples()
    if (result?.error) {
      setError(result.error)
      return
    }

    clearVoiceDraft()
    setError(null)
    setStatusMessage('Voice samples, style fingerprint, and linguistic profile deleted.')
  }, [clearVoiceDraft])

  return {
    draft,
    dirtyBySection,
    isDirty,
    uploadResetKey,
    saving,
    error,
    statusMessage,
    setDisplayName,
    setWritingSamples,
    setUploadedTexts,
    setPersona,
    setPrimaryDomain,
    setOutputType,
    setThinkingPhase,
    setDepthPreference,
    setEvidencePreference,
    setPreferredLanguage,
    discard,
    save,
    clearSamples,
    clearVoiceDraft,
  }
}
