/** Progress bar read by screen readers as "2 de 10 pagas" (role="progressbar"). */
export function Progress({ value, max, text, large }: { value: number; max: number; text: string; large?: boolean }) {
  const safeMax = Math.max(1, max);
  return <span className={`capp-progress${large ? " is-large" : ""}`} role="progressbar" aria-valuemin={0} aria-valuemax={safeMax} aria-valuenow={Math.min(value, safeMax)} aria-valuetext={text}>
    <span style={{ width: `${Math.round(Math.min(value, safeMax) / safeMax * 100)}%` }} />
  </span>;
}

/** The carnet as one square per installment: paid ones are black and the next one to pay is outlined. Read as "2 de 10 pagas". */
export function Carne({ statuses, text }: { statuses: string[]; text: string }) {
  const next = statuses.findIndex((status) => status !== "paid");
  return <span className="capp-carne" role="img" aria-label={text}>{statuses.map((status, index) => <span key={index} className={status === "paid" ? "is-paid" : index === next ? "is-next" : undefined}>{index + 1}</span>)}</span>;
}

/** Star rating as a fieldset: each option is announced as "N de 5 estrelas"; nothing is preselected. */
export function Stars({ name, legend, required }: { name: string; legend: string; required?: boolean }) {
  return <fieldset className="capp-stars-field">
    <legend>{legend}</legend>
    <div className="capp-stars">{[5, 4, 3, 2, 1].map((value) => <label key={value}>
      <input type="radio" name={name} value={value} required={required} aria-label={`${value} de 5 estrelas`} />
      <span aria-hidden="true">{"★".repeat(value)}</span>
    </label>)}</div>
  </fieldset>;
}
