'use client'

import { Suspense, useCallback, useEffect, useState, useTransition } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useShallow } from 'zustand/shallow'
import { useRouteSlice } from '@/components/RouteSliceLoader'
import { useAppStore } from '@/lib/stores/app-store'
import { resetWalkthroughs } from '@/app/actions/settings'
import { clearCompletedWalkthroughs } from '@/lib/walkthrough/session-completed'
import { colors, pageGradients, radii, accentAlpha } from '@/lib/design-tokens'
import { XIcon } from '@/app/(main)/dashboard/_components/Icons'
import SettingsNav from './SettingsNav'
import SettingsStickyBar from './SettingsStickyBar'
import { useSettingsDraft } from './useSettingsDraft'
import {
  resolveSettingsSection,
  type SettingsSection,
} from './settings-types'
import ProfilePanel from './panels/ProfilePanel'
import VoicePanel from './panels/VoicePanel'
import PreferencesPanel from './panels/PreferencesPanel'
import LanguagePanel from './panels/LanguagePanel'
import ImportPanel from './panels/ImportPanel'
import ModelPanel from './panels/ModelPanel'
import AccessPanel from './panels/AccessPanel'
import HelpPanel from './panels/HelpPanel'

function settingsSectionUrl(section: SettingsSection): string {
  if (section === 'profile') return '/settings'
  return `/settings?section=${section}`
}

function SettingsWorkspace() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [helpPending, startHelpTransition] = useTransition()
  const [helpError, setHelpError] = useState<string | null>(null)

  const { settingsForm, loadState } = useAppStore(
    useShallow((s) => ({
      settingsForm: s.settingsForm,
      loadState: s.loadState,
    }))
  )
  const sliceReady = useRouteSlice('settings')

  const urlSection = resolveSettingsSection(
    searchParams.get('section'),
    searchParams.get('import')
  )
  const [section, setSection] = useState<SettingsSection>(urlSection)

  // Sync only when the URL changes from outside (deep link / browser back)
  useEffect(() => {
    setSection(urlSection)
  }, [urlSection])

  const draftApi = useSettingsDraft(settingsForm)

  const selectSection = useCallback((next: SettingsSection) => {
    setSection(next)
    // Instant UI — avoid router.replace latency on every tab click
    window.history.replaceState(window.history.state, '', settingsSectionUrl(next))
  }, [])

  function handleReplayWalkthrough() {
    setHelpError(null)
    startHelpTransition(async () => {
      const result = await resetWalkthroughs()
      if (result.error) {
        setHelpError(result.error)
        return
      }
      clearCompletedWalkthroughs()
      router.push('/dashboard')
      router.refresh()
    })
  }

  const ready = loadState === 'ready' && sliceReady
  const showFooter = draftApi.isDirty || Boolean(draftApi.statusMessage) || Boolean(draftApi.error)

  return (
    <div
      className="settings-page"
      style={{
        width: '100%',
        minHeight: 'calc(100vh - 57px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '28px 24px',
        boxSizing: 'border-box',
        background: pageGradients.synthesis,
      }}
    >
      <div
        className="settings-modal"
        role="dialog"
        aria-label="Settings"
        style={{
          width: '100%',
          maxWidth: 920,
          height: 'min(720px, calc(100vh - 110px))',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: radii.sheet,
          overflow: 'hidden',
          background: 'rgba(16, 14, 28, 0.94)',
          border: `1px solid ${accentAlpha(0.16)}`,
          backdropFilter: 'blur(24px) saturate(150%)',
          WebkitBackdropFilter: 'blur(24px) saturate(150%)',
          boxShadow: `0 24px 80px rgba(0,0,0,0.55), 0 0 60px ${accentAlpha(0.06)}, inset 0 1px 0 rgba(255,255,255,0.05)`,
          position: 'relative',
        }}
      >
        <button
          type="button"
          aria-label="Close settings"
          onClick={() => router.push('/dashboard')}
          className="settings-close"
          style={{
            position: 'absolute',
            top: 14,
            right: 14,
            zIndex: 2,
            width: 32,
            height: 32,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: radii.sm,
            border: 'none',
            background: 'transparent',
            color: colors.slateMuted,
            cursor: 'pointer',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = accentAlpha(0.1)
            e.currentTarget.style.color = colors.accentLight
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'transparent'
            e.currentTarget.style.color = colors.slateMuted
          }}
        >
          <XIcon size={16} color="currentColor" />
        </button>

        <div
          className="settings-modal-body"
          style={{ display: 'flex', flex: 1, minHeight: 0 }}
        >
          <aside
            className="settings-aside purple-scroll"
            style={{
              width: 220,
              flexShrink: 0,
              padding: '20px 12px',
              borderRight: `1px solid ${accentAlpha(0.1)}`,
              background: 'rgba(10, 8, 22, 0.45)',
              overflowY: 'auto',
            }}
          >
            <SettingsNav
              active={section}
              dirtyBySection={draftApi.dirtyBySection}
              onSelect={selectSection}
              displayName={draftApi.draft.displayName}
            />
          </aside>

          <div
            className="settings-content"
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              minHeight: 0,
            }}
          >
            <div
              className="settings-panel-scroll purple-scroll"
              style={{
                flex: 1,
                overflowY: 'auto',
                padding: '28px 36px 32px',
                paddingRight: 48,
              }}
            >
              {!ready ? (
                <p
                  style={{
                    color: colors.foregroundSubtle,
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 14,
                  }}
                >
                  Loading settings…
                </p>
              ) : (
                <>
                  <div style={{ display: section === 'profile' ? 'block' : 'none' }}>
                    <ProfilePanel
                      displayName={draftApi.draft.displayName}
                      onChange={draftApi.setDisplayName}
                    />
                  </div>
                  <div style={{ display: section === 'voice' ? 'block' : 'none' }}>
                    <VoicePanel
                      writingSamples={draftApi.draft.writingSamples}
                      uploadedTexts={draftApi.draft.uploadedTexts}
                      uploadResetKey={draftApi.uploadResetKey}
                      onWritingSamplesChange={draftApi.setWritingSamples}
                      onUploadedTextsChange={draftApi.setUploadedTexts}
                      onClearSamples={() => void draftApi.clearSamples()}
                    />
                  </div>
                  <div style={{ display: section === 'preferences' ? 'block' : 'none' }}>
                    <PreferencesPanel
                      persona={draftApi.draft.persona}
                      primaryDomain={draftApi.draft.primaryDomain ?? ''}
                      outputType={draftApi.draft.outputType}
                      thinkingPhase={draftApi.draft.thinkingPhase}
                      depthPreference={draftApi.draft.depthPreference}
                      evidencePreference={draftApi.draft.evidencePreference}
                      onPersonaChange={draftApi.setPersona}
                      onPrimaryDomainChange={draftApi.setPrimaryDomain}
                      onOutputTypeChange={draftApi.setOutputType}
                      onThinkingPhaseChange={draftApi.setThinkingPhase}
                      onDepthPreferenceChange={draftApi.setDepthPreference}
                      onEvidencePreferenceChange={draftApi.setEvidencePreference}
                    />
                  </div>
                  <div style={{ display: section === 'language' ? 'block' : 'none' }}>
                    <LanguagePanel
                      preferredLanguage={draftApi.draft.preferredLanguage}
                      onChange={draftApi.setPreferredLanguage}
                    />
                  </div>
                  <div style={{ display: section === 'import' ? 'block' : 'none' }}>
                    <ImportPanel />
                  </div>
                  {section === 'model' ? (
                    <ModelPanel onLinguisticCleared={draftApi.clearVoiceDraft} />
                  ) : null}
                  {section === 'access' ? <AccessPanel /> : null}
                  <div style={{ display: section === 'help' ? 'block' : 'none' }}>
                    <HelpPanel
                      pending={helpPending}
                      error={helpError}
                      onReplayWalkthrough={handleReplayWalkthrough}
                    />
                  </div>
                </>
              )}
            </div>

            {showFooter ? (
              <SettingsStickyBar
                embedded
                visible={draftApi.isDirty}
                saving={draftApi.saving}
                error={draftApi.error}
                statusMessage={draftApi.statusMessage}
                onDiscard={draftApi.discard}
                onSave={() => void draftApi.save()}
              />
            ) : null}
          </div>
        </div>
      </div>

      <style>{`
        input::placeholder { color: #334155 !important; }
        textarea::placeholder { color: #334155 !important; }
        * { box-sizing: border-box; }
        select option { background: #0d0d1a; color: #e8e6f0; }
        .settings-nav-mobile { display: none; }
        .settings-nav-desktop { display: block; }
        @media (max-width: 767px) {
          .settings-page {
            align-items: stretch !important;
            padding: 12px !important;
          }
          .settings-modal {
            height: auto !important;
            min-height: calc(100vh - 80px) !important;
            max-height: none !important;
          }
          .settings-modal-body {
            flex-direction: column !important;
          }
          .settings-aside {
            width: 100% !important;
            border-right: none !important;
            border-bottom: 1px solid rgba(255,255,255,0.05) !important;
            padding: 16px 12px 12px !important;
            overflow: visible !important;
          }
          .settings-nav-desktop { display: none !important; }
          .settings-nav-mobile { display: block !important; }
          .settings-content > .settings-panel-scroll {
            padding: 20px 16px 28px !important;
          }
          .settings-close {
            top: 10px !important;
            right: 10px !important;
          }
        }
      `}</style>
    </div>
  )
}

export default function SettingsPageClient() {
  return (
    <Suspense
      fallback={
        <div
          style={{
            padding: '32px 40px',
            color: colors.foregroundSubtle,
            fontFamily: 'Inter, sans-serif',
            fontSize: 14,
            minHeight: 'calc(100vh - 57px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          Loading settings…
        </div>
      }
    >
      <SettingsWorkspace />
    </Suspense>
  )
}
