export function Loading({
  fullPage = false,
  shape = 'rows',
  count = 3,
}: {
  fullPage?: boolean
  shape?: 'rows' | 'metrics' | 'chart' | 'details'
  count?: number
}) {
  if (!fullPage)
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        aria-label="正在加载"
        className={`content-loading content-loading-${shape}${shape === 'metrics' ? ' metric-grid' : ''}`}
      >
        {shape === 'chart' ? (
          <div aria-hidden="true" className="loading-chart">
            <div className="loading-chart-summary">
              <span className="loading-block" />
              <span className="loading-block" />
            </div>
            <div className="loading-chart-grid" />
            <div className="loading-chart-summary">
              <span className="loading-block" />
              <span className="loading-block" />
            </div>
          </div>
        ) : (
          Array.from({ length: count }, (_, i) => (
            <div key={i} aria-hidden="true" className={`loading-${shape}-item`}>
              <span className="loading-block" />
              <span className="loading-block" />
              {shape !== 'details' && <span className="loading-block" />}
            </div>
          ))
        )}
      </div>
    )
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label="正在加载"
      className="app-loading app-loading-screen"
    >
      <div className="app-loading-content">
        <span className="app-loading-orbit" aria-hidden="true">
          <span className="app-loading-core" />
        </span>
        <span className="app-loading-label">
          LOADING
          <span className="app-loading-dots" aria-hidden="true">
            ...
          </span>
        </span>
      </div>
    </div>
  )
}
