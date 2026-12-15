'use client'

import { usePathname } from 'next/navigation'

const BONE = 'animate-pulse rounded-md bg-[#1a1a2e]'

function Bone({
  className = '',
  style,
}: {
  className?: string
  style?: React.CSSProperties
}) {
  return <div className={`${BONE} ${className}`.trim()} style={style} aria-hidden />
}

function DashboardSkeleton() {
  return (
    <div
      className="content-skeleton-dashboard dashboard-main-inner"
      style={{ padding: '32px 40px', display: 'flex', flexDirection: 'column', gap: 56 }}
    >
      {/* Capture bar */}
      <section
        className="rounded-xl border border-white/[0.06] bg-white/[0.03]"
        style={{ height: 100, padding: '20px 24px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
      >
        <Bone style={{ height: 14, width: '40%' }} />
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <Bone className="rounded-full" style={{ width: 28, height: 28 }} />
          <Bone className="rounded-full" style={{ width: 28, height: 28 }} />
        </div>
      </section>

      {/* Since you were last here banner */}
      <section
        className="rounded-xl border border-violet-500/20"
        style={{
          height: 80,
          padding: '18px 24px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 10,
          background: 'rgba(139, 92, 246, 0.06)',
        }}
      >
        <Bone style={{ height: 10, width: 140 }} />
        <Bone style={{ height: 14, width: '62%' }} />
      </section>

      {/* Developed */}
      <section>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <Bone style={{ height: 12, width: 120 }} />
          <div style={{ display: 'flex', gap: 8 }}>
            <Bone className="rounded-md" style={{ width: 52, height: 28 }} />
            <Bone className="rounded-md" style={{ width: 52, height: 28 }} />
          </div>
        </div>
        <div className="content-skeleton-developed-row" style={{ display: 'flex', gap: 16, overflow: 'hidden' }}>
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={`dev-card-${i}`}
              className="content-skeleton-developed-card shrink-0 rounded-xl border border-white/[0.06] bg-white/[0.025]"
              style={{
                width: 380,
                height: 220,
                padding: 20,
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              <Bone style={{ height: 16, width: '88%' }} />
              <Bone style={{ height: 14, width: '72%' }} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                <Bone style={{ height: 10, width: '90%' }} />
                <Bone style={{ height: 10, width: '78%' }} />
                <Bone style={{ height: 10, width: '64%' }} />
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
                <Bone className="rounded-full" style={{ width: 72, height: 24 }} />
                <Bone className="rounded-full" style={{ width: 72, height: 24 }} />
                <Bone className="rounded-full" style={{ width: 72, height: 24 }} />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* All thoughts */}
      <section>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, gap: 12 }}>
          <Bone style={{ height: 12, width: 110 }} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {Array.from({ length: 4 }).map((_, i) => (
              <Bone key={`filter-${i}`} className="rounded-full" style={{ width: 64, height: 26 }} />
            ))}
          </div>
        </div>
        <div className="content-skeleton-ideas-grid ideas-grid" style={{ display: 'grid', gap: 16 }}>
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={`idea-card-${i}`}
              className="rounded-xl border border-white/[0.06] bg-white/[0.025]"
              style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12, minHeight: 148 }}
            >
              <Bone style={{ height: 14, width: '92%' }} />
              <Bone style={{ height: 12, width: '68%' }} />
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Bone className="rounded-full" style={{ width: 56, height: 20 }} />
                <Bone className="rounded-full" style={{ width: 48, height: 20 }} />
                <Bone className="rounded-full" style={{ width: 62, height: 20 }} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto' }}>
                <Bone style={{ height: 10, width: 72 }} />
                <div style={{ display: 'flex', gap: 6 }}>
                  <Bone className="rounded-full" style={{ width: 22, height: 22 }} />
                  <Bone className="rounded-full" style={{ width: 22, height: 22 }} />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

function SynthesisSkeleton() {
  return (
    <div style={{ position: 'relative', zIndex: 1 }}>
      {/* Hero */}
      <section className="content-skeleton-synthesis-hero" style={{ padding: '28px 40px 32px', maxWidth: 840 }}>
        <Bone style={{ height: 10, width: 72, marginBottom: 12 }} />
        <Bone style={{ height: 28, width: '100%', marginBottom: 10 }} />
        <Bone style={{ height: 28, width: '78%', marginBottom: 16 }} />
        <Bone style={{ height: 14, width: '96%', marginBottom: 8 }} />
        <Bone style={{ height: 14, width: '88%', marginBottom: 16 }} />
        <Bone style={{ height: 10, width: 120 }} />
      </section>

      {/* Centred card */}
      <section
        className="content-skeleton-synthesis-body"
        style={{ padding: '36px 40px 44px', display: 'flex', justifyContent: 'center' }}
      >
        <div
          className="rounded-2xl border border-white/[0.08] bg-white/[0.03]"
          style={{
            width: '100%',
            maxWidth: 760,
            padding: '28px 32px',
            display: 'flex',
            flexDirection: 'column',
            gap: 20,
          }}
        >
          <Bone style={{ height: 24, width: '72%' }} />

          <div
            style={{
              borderLeft: '2px solid rgba(139, 92, 246, 0.35)',
              paddingLeft: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <Bone style={{ height: 10, width: 160 }} />
            <Bone style={{ height: 14, width: '100%' }} />
            <Bone style={{ height: 14, width: '94%' }} />
            <Bone style={{ height: 14, width: '88%' }} />
            <Bone style={{ height: 14, width: '76%' }} />
          </div>

          <div>
            <Bone style={{ height: 10, width: 220, marginBottom: 10 }} />
            <Bone style={{ height: 13, width: '100%', marginBottom: 6 }} />
            <Bone style={{ height: 13, width: '92%' }} />
          </div>

          <div>
            <Bone style={{ height: 10, width: 240, marginBottom: 12 }} />
            <div style={{ display: 'flex', gap: 8 }}>
              <Bone className="rounded-full" style={{ width: 88, height: 28 }} />
              <Bone className="rounded-full" style={{ width: 100, height: 28 }} />
              <Bone className="rounded-full" style={{ width: 108, height: 28 }} />
            </div>
          </div>

          <div>
            <Bone style={{ height: 10, width: 200, marginBottom: 12 }} />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {Array.from({ length: 5 }).map((_, i) => (
                <Bone key={`tag-${i}`} className="rounded-full" style={{ width: 72, height: 24 }} />
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

function ArchiveSkeleton() {
  return (
    <div className="content-skeleton-archive" style={{ padding: '32px 40px', minHeight: 'calc(100vh - 57px)' }}>
      <Bone style={{ height: 28, width: 280, marginBottom: 12 }} />
      <Bone style={{ height: 16, width: 480, maxWidth: '100%', marginBottom: 48 }} />
      <div
        style={{
          minHeight: 'calc(100vh - 220px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Bone style={{ height: 16, width: 320, maxWidth: '90%' }} />
      </div>
    </div>
  )
}

function DeletedSkeleton() {
  return (
    <div className="content-skeleton-deleted" style={{ padding: '32px 40px' }}>
      <Bone style={{ height: 28, width: 240, marginBottom: 24 }} />

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 12,
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <Bone style={{ height: 10, width: 130 }} />
        <Bone style={{ height: 12, width: 280, maxWidth: '55%' }} />
      </div>

      <div
        className="rounded-[14px] border border-white/[0.08] bg-white/[0.02]"
        style={{ padding: 16, display: 'flex', flexDirection: 'column' }}
      >
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={`deleted-row-${i}`}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 16,
                padding: '12px 0',
              }}
            >
              <div style={{ flex: '1 1 200px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <Bone style={{ height: 14, width: '88%' }} />
                <Bone style={{ height: 10, width: 160 }} />
              </div>
              <Bone className="rounded-[10px] shrink-0" style={{ width: 80, height: 34 }} />
            </div>
            {i < 7 && <div style={{ height: 1, background: 'rgba(255,255,255,0.06)' }} />}
          </div>
        ))}
      </div>
    </div>
  )
}

function SettingsSkeleton() {
  return (
    <div
      className="content-skeleton-settings"
      style={{
        width: '100%',
        minHeight: 'calc(100vh - 57px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '28px 24px',
        boxSizing: 'border-box',
        background: `
          radial-gradient(ellipse at 20% 50%, rgba(139, 92, 246, 0.04) 0%, transparent 60%),
          radial-gradient(ellipse at 80% 20%, rgba(99, 102, 241, 0.03) 0%, transparent 50%),
          #0d0d14
        `,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 920,
          height: 'min(720px, calc(100vh - 110px))',
          display: 'flex',
          borderRadius: 16,
          overflow: 'hidden',
          border: '1px solid rgba(139, 92, 246, 0.16)',
          background: 'rgba(16, 14, 28, 0.94)',
          boxShadow: '0 24px 80px rgba(0,0,0,0.45)',
        }}
      >
        {/* Left nav */}
        <div
          style={{
            width: 220,
            flexShrink: 0,
            padding: '20px 12px',
            borderRight: '1px solid rgba(139, 92, 246, 0.1)',
            background: 'rgba(10, 8, 22, 0.45)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 8px 16px' }}>
            <Bone className="rounded-full" style={{ width: 28, height: 28, flexShrink: 0 }} />
            <div style={{ flex: 1 }}>
              <Bone style={{ height: 12, width: '70%', marginBottom: 6 }} />
              <Bone style={{ height: 8, width: '40%' }} />
            </div>
          </div>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Bone
              key={i}
              className="rounded-lg"
              style={{
                height: 34,
                width: '100%',
                opacity: i === 1 ? 0.9 : 0.45,
              }}
            />
          ))}
        </div>

        {/* Content */}
        <div style={{ flex: 1, padding: '28px 36px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Bone style={{ height: 22, width: 120 }} />
          <Bone style={{ height: 12, width: 280, maxWidth: '90%', marginBottom: 8 }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, margin: '8px 0 12px' }}>
            <Bone className="rounded-full" style={{ width: 48, height: 48, flexShrink: 0 }} />
            <div style={{ flex: 1 }}>
              <Bone style={{ height: 14, width: 140, marginBottom: 8 }} />
              <Bone style={{ height: 10, width: 200 }} />
            </div>
          </div>
          <Bone style={{ height: 12, width: 180, marginBottom: 8 }} />
          <Bone className="rounded-xl border border-white/[0.08]" style={{ height: 40, width: '100%' }} />
        </div>
      </div>
    </div>
  )
}

function resolveSkeleton(pathname: string) {
  if (pathname.startsWith('/synthesis')) return <SynthesisSkeleton />
  if (pathname.startsWith('/archive')) return <ArchiveSkeleton />
  if (pathname.startsWith('/deleted')) return <DeletedSkeleton />
  if (pathname.startsWith('/settings')) return <SettingsSkeleton />
  if (pathname.startsWith('/dashboard')) return <DashboardSkeleton />
  return null
}

export default function ContentSkeleton() {
  const pathname = usePathname()

  if (pathname.startsWith('/graph')) return null

  if (
    pathname === '/' ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/welcome') ||
    pathname.startsWith('/onboarding') ||
    pathname.startsWith('/forgot-password') ||
    pathname.startsWith('/reset-password') ||
    pathname.startsWith('/exploration')
  ) {
    return null
  }

  const variant = resolveSkeleton(pathname)
  if (!variant) return null

  const style: React.CSSProperties = {
    width: '100%',
    minHeight: '100vh',
    background: '#0d0d14',
  }

  return (
    <div className="content-skeleton-root" style={style}>
      {variant}
    </div>
  )
}
