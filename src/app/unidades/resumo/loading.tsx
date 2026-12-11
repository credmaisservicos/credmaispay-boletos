/** Same outline as the summary (filters, three cards) while the numbers load; no totals are shown before they exist. */
export default function Loading() {
  return <div className="chronicle-page units-main" aria-busy="true">
    <span className="screen-reader-only" role="status">Carregando o resumo das unidades…</span>
    <div className="unit-skeleton" aria-hidden="true">
      <i className="om-shimmer unit-skeleton-title" />
      <i className="om-shimmer unit-skeleton-filters" />
      <ul className="units-grid">{[0, 1].map((key) => <li key={key} className="unit-card"><i className="om-shimmer unit-skeleton-line" /><i className="om-shimmer unit-skeleton-line" /><i className="om-shimmer unit-skeleton-line" /></li>)}</ul>
    </div>
  </div>;
}
