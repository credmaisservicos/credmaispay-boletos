import { CheckCircle2, Circle } from "lucide-react";

export type NextStep = { key: string; label: string; done: boolean; href: string; hint: string };

/**
 * Checklist after approval, at the top of the request (on phones the action cards sit far below):
 * complete the sale, confirm the customer's code, contract acceptance and the entry payment. The first
 * pending step is highlighted with a link to its card.
 */
export function NextStepCard({ steps }: { steps: NextStep[] }) {
  const next = steps.find((step) => !step.done);
  return <section className="detail-card next-step-card" aria-label="Próximo passo">
    <h2>{next ? `Próximo passo: ${next.label}` : "Tudo pronto nesta venda"}</h2>
    {next && <p>{next.hint}</p>}
    <ol className="next-step-list">
      {steps.map((step) => <li key={step.key} className={step.done ? "is-done" : step === next ? "is-next" : ""}>
        {step.done ? <CheckCircle2 size={16} aria-hidden /> : <Circle size={16} aria-hidden />}
        {step.done ? <span>{step.label}</span> : <a href={step.href}>{step.label}</a>}
        <span className="screen-reader-only">{step.done ? "feito" : step === next ? "próximo" : "pendente"}</span>
      </li>)}
    </ol>
    {next && <a className="button-primary" href={next.href}>Ir para: {next.label}</a>}
  </section>;
}
