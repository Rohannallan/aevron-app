'use client'

export function SkeletonDevelopedCard() {
  return (
    <div
      className="content-skeleton-developed-card"
      style={{
      width: '320px',
      minWidth: '320px',
      height: '220px',
      background: 'rgba(255, 255, 255, 0.03)',
      border: '1px solid rgba(255, 255, 255, 0.06)',
      borderRadius: '14px',
      padding: '20px',
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
    }}
    >
      <div className="skeleton-line" style={{ width: '70%', height: '16px', borderRadius: '6px' }} />
      <div className="skeleton-line" style={{ width: '90%', height: '12px', borderRadius: '6px' }} />
      <div className="skeleton-line" style={{ width: '80%', height: '12px', borderRadius: '6px' }} />
      <div className="skeleton-line" style={{ width: '60%', height: '12px', borderRadius: '6px' }} />
      <div style={{ marginTop: 'auto', display: 'flex', gap: '12px' }}>
        <div className="skeleton-line" style={{ width: '120px', height: '12px', borderRadius: '6px' }} />
        <div className="skeleton-line" style={{ width: '100px', height: '12px', borderRadius: '6px' }} />
      </div>
    </div>
  )
}

export function SkeletonIdeaCard() {
  return (
    <div style={{
      background: 'rgba(255, 255, 255, 0.03)',
      border: '1px solid rgba(255, 255, 255, 0.06)',
      borderRadius: '12px',
      padding: '16px',
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
    }}>
      <div className="skeleton-line" style={{ width: '85%', height: '14px', borderRadius: '6px' }} />
      <div className="skeleton-line" style={{ width: '65%', height: '12px', borderRadius: '6px' }} />
      <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
        <div className="skeleton-line" style={{ width: '48px', height: '18px', borderRadius: '999px' }} />
        <div className="skeleton-line" style={{ width: '56px', height: '18px', borderRadius: '999px' }} />
      </div>
    </div>
  )
}
