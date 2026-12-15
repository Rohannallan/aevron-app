'use client'

export default function OnboardingSignInLink() {
  return (
    <div
      style={{
        position: 'fixed',
        top: 'clamp(24px, 3.5vh, 40px)',
        right: 'clamp(28px, 4vw, 52px)',
        zIndex: 10,
      }}
    >
      <p
        style={{
          margin: 0,
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          color: 'rgba(226,232,240,0.45)',
        }}
      >
        Already on Aevron?{' '}
        <a
          href="/login?next=/onboarding/finish"
          style={{
            color: '#a78bfa',
            fontWeight: 500,
            textDecoration: 'none',
          }}
          onMouseEnter={e => {
            e.currentTarget.style.color = '#c4b5fd'
          }}
          onMouseLeave={e => {
            e.currentTarget.style.color = '#a78bfa'
          }}
        >
          Sign in
        </a>
      </p>
    </div>
  )
}
