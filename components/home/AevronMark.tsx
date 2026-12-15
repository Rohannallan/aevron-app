/** Aevron logo mark — the chrome "A" with the spark, matching the auth pages. */
export default function AevronMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="20 10 160 170"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden
      style={{ filter: 'drop-shadow(0 0 8px rgba(124,92,255,0.3))', flexShrink: 0 }}
    >
      <defs>
        <linearGradient id="aevronMarkChrome" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="35%" stopColor="#d6cfee" />
          <stop offset="65%" stopColor="#7e76a3" />
          <stop offset="100%" stopColor="#cfc7ee" />
        </linearGradient>
        <linearGradient id="aevronMarkSpark" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#b89dff" />
          <stop offset="100%" stopColor="#5a37d9" />
        </linearGradient>
      </defs>
      <path d="M100 18 L172 178 L150 178 L100 64 L50 178 L28 178 Z" fill="url(#aevronMarkChrome)" />
      <g transform="translate(100 134)">
        <path
          d="M0 -19 C 1.5 -6, 6 -1.5, 19 0 C 6 1.5, 1.5 6, 0 19 C -1.5 6, -6 1.5, -19 0 C -6 -1.5, -1.5 -6, 0 -19 Z"
          fill="url(#aevronMarkSpark)"
        />
      </g>
    </svg>
  )
}
