/** Store route loading state: the page outline (heading, three cards, a list) shimmering while the data arrives. */
export function StorePageSkeleton() {
  return <div className="page-content ob-page store-skeleton" aria-busy="true">
    <span className="screen-reader-only" role="status">Carregando…</span>
    <div className="store-skeleton-head" aria-hidden="true"><i className="om-shimmer" /><i className="om-shimmer" /></div>
    <div className="store-skeleton-cards" aria-hidden="true">{[0, 1, 2].map((key) => <div key={key} className="ob-card"><i className="om-shimmer" /><i className="om-shimmer" /></div>)}</div>
    <div className="ob-card store-skeleton-list" aria-hidden="true">{[0, 1, 2, 3, 4].map((key) => <i key={key} className="om-shimmer" />)}</div>
  </div>;
}
