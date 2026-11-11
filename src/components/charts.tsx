import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Black-and-white charts drawn on the server (SVG and CSS only; styles in src/styles/mono.css).
 * Every mark shows its value in a tooltip on hover and on keyboard focus, and carries the same text
 * as its accessible name. The page keeps the numbers as text next to each chart.
 */

type Point = { key: string; label: string; value: number; display: string; compare?: number; compareDisplay?: string };

/** Small trend line for an indicator; decorative (the number beside it is the information). */
export function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const max = Math.max(...values), min = Math.min(...values), span = max - min || 1;
  const d = values.map((value, index) => `${index ? "L" : "M"}${(index * 74 / (values.length - 1)).toFixed(1)} ${(24 - (value - min) / span * 22).toFixed(1)}`).join(" ");
  return <svg className="cx-spark" viewBox="0 0 74 26" aria-hidden="true"><path pathLength={1} d={d} /></svg>;
}

/** One series as a line with a soft area; `compare` adds a dashed second series. The last point is the current one. */
export function LineChart({ title, caption, points, legend, compareLegend }: {
  title: string; caption?: string; points: Point[]; legend?: string; compareLegend?: string;
}) {
  const width = 600, height = 190;
  const values = points.flatMap((point) => [point.value, point.compare ?? 0]);
  const min = Math.min(...values, 0) * 1.12;
  const max = Math.max(...values, 0) * 1.12;
  // All zero (no movement yet): draw a flat line at the base instead of hiding the chart.
  const range = max - min || 1;
  const x = (index: number) => points.length > 1 ? index * width / (points.length - 1) : width / 2;
  const y = (value: number) => height - (value - min) / (range || 1) * height;
  const path = (pick: (point: Point) => number) => points.map((point, index) => `${index ? "L" : "M"}${x(index).toFixed(1)} ${y(pick(point)).toFixed(1)}`).join(" ");
  const hasCompare = points.some((point) => point.compare !== undefined);
  return <figure className="cx" aria-label={title}>
    <figcaption className="cx-head"><strong>{title}</strong>{legend && <span className="cx-tag">{legend}</span>}{hasCompare && compareLegend && <span className="cx-tag is-hollow">{compareLegend}</span>}{caption && <span>{caption}</span>}</figcaption>
    {points.length < 2 ? <p className="empty-state is-compact">Sem meses suficientes para o gráfico.</p> : <>
      <div className="cx-line" role="list">
        {[.25, .5, .75].map((step) => <span key={step} className="cx-line-grid" style={{ top: `${step * 100}%` }} />)}
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
          {min < 0 && <line x1="0" x2={width} y1={y(0)} y2={y(0)} stroke="currentColor" strokeOpacity=".35" vectorEffect="non-scaling-stroke" />}
          <path className="cx-line-area" d={`${path((point) => point.value)} L${width} ${y(0)} L0 ${y(0)} Z`} />
          {hasCompare && <path className="cx-line-compare" vectorEffect="non-scaling-stroke" d={path((point) => point.compare ?? 0)} />}
          <path className="cx-line-path" vectorEffect="non-scaling-stroke" d={path((point) => point.value)} />
        </svg>
        {points.map((point, index) => {
          const tip = `${point.label}\n${legend ? `${legend}: ` : ""}${point.display}${point.compareDisplay ? `\n${compareLegend ?? "Comparação"}: ${point.compareDisplay}` : ""}`;
          return <span key={point.key} role="listitem" tabIndex={0} className={`cx-pt${index === points.length - 1 ? " is-current" : ""}`} aria-label={tip.replaceAll("\n", ", ")} data-tip={tip}
            style={{ left: `${x(index) / width * 100}%`, width: `${100 / points.length}%`, ["--y" as string]: `${y(point.value) / height * 100}%` }} />;
        })}
      </div>
      <div className="cx-x" aria-hidden="true">{points.map((point, index) => <span key={point.key} className={index === points.length - 1 ? "is-current" : undefined}>{point.label}</span>)}</div>
    </>}
  </figure>;
}

/** Share of a whole as a ring, with the legend rows (label and amount) beside it. */
export function RingChart({ title, caption, share, center, centerLabel, rows }: {
  title: string; caption?: string;
  /** 0 to 1. */
  share: number; center: string; centerLabel: string;
  rows: { label: string; display: string; tone?: "solid" | "hollow" | "bad" }[];
}) {
  const value = Math.max(0, Math.min(1, share));
  return <figure className="cx" aria-label={title}>
    <figcaption className="cx-head"><strong>{title}</strong>{caption && <span>{caption}</span>}</figcaption>
    <div className="cx-ring">
      <div className="cx-ring-plot" role="img" aria-label={`${center} ${centerLabel}`}>
        <svg viewBox="0 0 120 120" aria-hidden="true"><circle className="cx-ring-track" cx="60" cy="60" r="50" /><circle className="cx-ring-value" cx="60" cy="60" r="50" pathLength={1} style={{ strokeDasharray: `${value} 1` }} /></svg>
        <div className="cx-ring-mid"><strong>{center}</strong><span>{centerLabel}</span></div>
      </div>
      <dl className="cx-legend">{rows.map((row) => <div key={row.label}><dt className={`cx-tag${row.tone === "hollow" ? " is-hollow" : row.tone === "bad" ? " is-bad" : ""}`}>{row.label}</dt><dd>{row.display}</dd></div>)}</dl>
    </div>
  </figure>;
}

/** Period movement can include sales from older requests; size against the largest step. */
export function FunnelChart({ title, caption, steps }: { title: string; caption?: string; steps: { label: string; value: number; tip?: string }[] }) {
  const max = Math.max(0, ...steps.map((step) => step.value));
  return <figure className="cx" aria-label={title}>
    <figcaption className="cx-head"><strong>{title}</strong>{caption && <span>{caption}</span>}</figcaption>
    {<ol className="cx-funnel">
      {steps.map((step) => <li key={step.label} tabIndex={0} data-tip={step.tip ?? `${step.label}: ${step.value}`} aria-label={step.tip ?? `${step.label}: ${step.value}`}>
        <i style={{ width: `${step.value > 0 && max > 0 ? Math.max(2, step.value / max * 100) : 0}%` }} /><span>{step.label}<b>{step.value}</b></span>
      </li>)}
    </ol>}
  </figure>;
}

/** Ranked horizontal bars; `hatch` draws them striped (used for the "bad" ranking next to a solid one). */
export function RankBars({ title, rows, hatch = false, empty }: {
  title: ReactNode; hatch?: boolean; empty: string;
  rows: { key: string; label: string; href?: string; value: number; display: string; tip?: string }[];
}) {
  const max = Math.max(...rows.map((row) => row.value), 0);
  return <div className="cx">
    <div className="cx-head"><span className={`cx-tag${hatch ? " is-hatch" : ""}`}>{title}</span></div>
    {rows.length === 0 || max <= 0 ? <p className="empty-state is-compact">{empty}</p> : <ol className={`cx-rank${hatch ? " is-hatch" : ""}`}>
      {rows.map((row) => <li key={row.key} tabIndex={0} data-tip={row.tip ?? `${row.label}\n${row.display}`} aria-label={`${row.label}: ${row.display}`}>
        {row.href ? <Link href={row.href}>{row.label}</Link> : <span>{row.label}</span>}
        <p><i style={{ width: `${Math.max(2, row.value / max * 100)}%` }} /></p><strong>{row.display}</strong>
      </li>)}
    </ol>}
  </div>;
}

/** Parts of a whole as a donut with several coloured slices (CSS colours such as var(--chart-1)) and the legend. */
export function DonutChart({ title, caption, center, centerLabel, slices }: {
  title: string; caption?: string; center: string; centerLabel: string;
  slices: { label: string; value: number; display: string; color: string }[];
}) {
  const total = slices.reduce((sum, slice) => sum + Math.max(0, slice.value), 0);
  const drawn = slices.filter((slice) => slice.value > 0);
  const starts = drawn.map((_, index) => drawn.slice(0, index).reduce((sum, slice) => sum + slice.value / total, 0));
  return <figure className="cx" aria-label={title}>
    <figcaption className="cx-head"><strong>{title}</strong>{caption && <span>{caption}</span>}</figcaption>
    {<div className="cx-donut">
      <div className="cx-donut-plot cx-ring-plot" role="img" aria-label={`${title}: ${slices.map((slice) => `${slice.label} ${slice.display}`).join(", ")}`}>
        <svg viewBox="0 0 120 120" aria-hidden="true"><circle className="cx-donut-track" cx="60" cy="60" r="48" />
          {drawn.map((slice, index) => {
            const share = slice.value / total, gap = drawn.length > 1 ? .006 : 0;
            return <circle key={slice.label} cx="60" cy="60" r="48" pathLength={1} stroke={slice.color} style={{ strokeDasharray: `${Math.max(share - gap, .002)} 1`, strokeDashoffset: -starts[index] }} />;
          })}
        </svg>
        <div className="cx-ring-mid"><strong>{center}</strong><span>{centerLabel}</span></div>
      </div>
      <dl className="cx-legend">{slices.map((slice) => <div key={slice.label}><dt className="cx-tag" style={{ ["--dot" as string]: slice.color }}>{slice.label}<span>{total > 0 ? `${Math.round(slice.value / total * 100)}%` : ""}</span></dt><dd>{slice.display}</dd></div>)}</dl>
    </div>}
  </figure>;
}

/** One stacked horizontal bar (parts of a whole in order, e.g. late ranges) with a legend of label, count and amount. */
export function SegmentBar({ title, caption, parts }: {
  title: string; caption?: string;
  parts: { label: string; value: number; display: string; detail?: string; color: string }[];
}) {
  const total = parts.reduce((sum, part) => sum + Math.max(0, part.value), 0);
  return <figure className="cx" aria-label={title}>
    <figcaption className="cx-head"><strong>{title}</strong>{caption && <span>{caption}</span>}</figcaption>
    <div className="cx-seg" role="img" aria-label={parts.map((part) => `${part.label}: ${part.display}`).join(", ")}>
      {total > 0 && parts.filter((part) => part.value > 0).map((part) => <i key={part.label} style={{ width: `${part.value / total * 100}%`, background: part.color }} />)}
    </div>
    <dl className="cx-seg-legend">{parts.map((part) => <div key={part.label}><dt className="cx-tag" style={{ ["--dot" as string]: part.color }}>{part.label}</dt><dd><strong>{part.display}</strong>{part.detail && <small>{part.detail}</small>}</dd></div>)}</dl>
  </figure>;
}

/** How a result is built: each step adds (up) or subtracts (down) from the running total; `total` steps show the sum. */
export function Waterfall({ title, caption, steps, format }: {
  title: string; caption?: string;
  steps: { label: string; value: number; total?: boolean }[];
  format: (value: number) => string;
}) {
  const bars = steps.reduce<{ label: string; value: number; total: boolean; from: number; to: number }[]>((list, step) => {
    const before = list.length ? list[list.length - 1].to : 0;
    const to = step.total ? step.value : before + step.value;
    return [...list, { label: step.label, value: step.value, total: Boolean(step.total), from: step.total ? 0 : before, to }];
  }, []);
  const low = Math.min(0, ...bars.flatMap((bar) => [bar.from, bar.to])), high = Math.max(0, ...bars.flatMap((bar) => [bar.from, bar.to]));
  const span = high - low || 1;
  const pct = (value: number) => (value - low) / span * 100;
  return <figure className="cx" aria-label={title}>
    <figcaption className="cx-head"><strong>{title}</strong>{caption && <span>{caption}</span>}</figcaption>
    <ol className="cx-fall" style={{ ["--zero" as string]: `${pct(0)}%` }}>
      {bars.map((bar) => <li key={bar.label} className={bar.total ? "is-total" : bar.value < 0 ? "is-down" : "is-up"} tabIndex={0} aria-label={`${bar.label}: ${format(bar.value)}`} data-tip={`${bar.label}\n${format(bar.value)}`}>
        <span className="cx-fall-plot"><i style={{ bottom: `${pct(Math.min(bar.from, bar.to))}%`, height: `${Math.max(.8, Math.abs(pct(bar.to) - pct(bar.from)))}%` }} /></span>
        <strong>{format(bar.value)}</strong><small>{bar.label}</small>
      </li>)}
    </ol>
  </figure>;
}
