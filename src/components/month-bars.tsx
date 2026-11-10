/**
 * Single-series monthly bar chart (one measure, one axis). Past months are gray and the last point
 * (the current month) is black. Each bar shows its value on hover/focus; only the highest month is
 * labeled. The page keeps the full table as the text view.
 */
export function MonthBars({ title, caption, points, currentKey }: {
  title: string; caption: string;
  /** Key of the current month; defaults to the last point. Pass null when no point is the current month. */
  currentKey?: string | null;
  points: { key: string; label: string; value: number; display: string }[];
}) {
  const max = Math.max(...points.map((point) => point.value), 0);
  const peak = points.findIndex((point) => point.value === max && max > 0);
  const current = currentKey === undefined ? points.length - 1 : points.findIndex((point) => point.key === currentKey);
  return <figure className="month-bars" aria-label={title}>
    <figcaption><strong>{title}</strong><span>{caption}</span></figcaption>
    {max <= 0 ? <p className="empty-state is-compact">Sem valores no período.</p> : <div className="month-bars-plot" role="list">
      {points.map((point, index) => <div key={point.key} className={`month-bar${index === current ? " is-current" : ""}`} role="listitem" tabIndex={0} aria-label={`${point.label}: ${point.display}`}>
        <span className="month-bar-tip">{point.label}: {point.display}</span>
        {index === peak && <span className="month-bar-label">{point.display}</span>}
        <span className="month-bar-fill" style={{ height: `${Math.max(2, Math.round(point.value / max * 100))}%` }} />
        <small>{point.label}</small>
      </div>)}
    </div>}
  </figure>;
}
