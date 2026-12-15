/** Matches production TopBar logo lockup (32px mark + 20px wordmark). */
export default function OnboardingWordmark({ idPrefix = 'ob' }: { idPrefix?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, marginBottom: 4 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 32,
          height: 32,
          flexShrink: 0,
        }}
      >
        <svg
          width="32"
          height="32"
          viewBox="20 10 160 170"
          xmlns="http://www.w3.org/2000/svg"
          style={{ filter: 'drop-shadow(0 0 8px rgba(124,92,255,0.35))' }}
          aria-hidden
        >
          <defs>
            <linearGradient id={`${idPrefix}Chrome`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="35%" stopColor="#d6cfee" />
              <stop offset="65%" stopColor="#7e76a3" />
              <stop offset="100%" stopColor="#cfc7ee" />
            </linearGradient>
            <linearGradient id={`${idPrefix}Spark`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#b89dff" />
              <stop offset="100%" stopColor="#5a37d9" />
            </linearGradient>
          </defs>
          <path
            d="M100 18 L172 178 L150 178 L100 64 L50 178 L28 178 Z"
            fill={`url(#${idPrefix}Chrome)`}
          />
          <g transform="translate(100 134)">
            <path
              d="M0 -19 C 1.5 -6, 6 -1.5, 19 0 C 6 1.5, 1.5 6, 0 19 C -1.5 6, -6 1.5, -19 0 C -6 -1.5, -1.5 -6, 0 -19 Z"
              fill={`url(#${idPrefix}Spark)`}
            />
          </g>
        </svg>
      </div>
      <span
        style={{
          fontFamily: "'Helvetica Neue', Arial, sans-serif",
          fontWeight: 600,
          fontSize: 20,
          letterSpacing: '6px',
          textTransform: 'uppercase',
          color: '#ffffff',
          lineHeight: 1,
          display: 'flex',
          alignItems: 'center',
        }}
      >
        AEVRON
      </span>
    </div>
  )
}
