import { SkeletonDevelopedCard, SkeletonIdeaCard } from './_components/SkeletonCard'

export default function DashboardLoading() {
  return (
    <div style={{
      width: '100%',
      minHeight: '100vh',
      background: `
        radial-gradient(ellipse at 20% 50%, rgba(139, 92, 246, 0.04) 0%, transparent 60%),
        radial-gradient(ellipse at 80% 20%, rgba(99, 102, 241, 0.03) 0%, transparent 50%),
        #0d0d14
      `,
    }}>
      <main
        className="purple-scroll dashboard-main"
        style={{
          minHeight: '100vh',
          overflowY: 'auto',
          scrollBehavior: 'smooth',
        }}
      >
        <div className="dashboard-main-inner" style={{ display: 'flex', flexDirection: 'column', gap: 56 }}>
          <section>
            <div className="content-skeleton-developed-row" style={{ display: 'flex', gap: 16, overflowX: 'hidden' }}>
              {Array.from({ length: 3 }).map((_, index) => (
                <SkeletonDevelopedCard key={`dev-skeleton-${index}`} />
              ))}
            </div>
          </section>

          <section>
            <div className="ideas-grid" style={{ display: 'grid', gap: 16 }}>
              {Array.from({ length: 6 }).map((_, index) => (
                <SkeletonIdeaCard key={`idea-skeleton-${index}`} />
              ))}
            </div>
          </section>
        </div>
      </main>

      <style>{`
        .ideas-grid { grid-template-columns: repeat(3, 1fr); }
        @media (max-width: 1200px) {
          .ideas-grid { grid-template-columns: repeat(2, 1fr); }
        }
      `}</style>
    </div>
  )
}
