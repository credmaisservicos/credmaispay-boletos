import { CheckCircle2, Circle } from "lucide-react";
import Link from "next/link";

export type NextStep = { key: string; label: string; done: boolean; href: string; hint: string };

/**
 * Checklist after approval, at the top of the request (on phones the action cards sit far below):
 * complete the sale, confirm the customer's code, contract acceptance and the entry payment. The first
 * pending step is highlighted with a link to its card.
 */
export function NextStepCard({ steps, closed = false, emptyText = "Não há nenhuma ação pendente nesta venda." }: { steps: NextStep[]; closed?: boolean; emptyText?: string }) {
  const next = steps.find((step) => !step.done);
  return <section className={`detail-card next-step-card${closed ? " is-closed" : ""}`} aria-label="Próximo passo">
    <h2>{closed ? "Fluxo encerrado" : next ? `Próximo passo: ${next.label}` : "Tudo pronto nesta venda"}</h2>
    {next && <p>{next.hint}</p>}
    {!next && <p>{emptyText}</p>}
    {steps.length > 0 && <ol className="next-step-list">
      {steps.map((step) => <li key={step.key} className={step.done ? "is-done" : step === next ? "is-next" : ""}>
        {step.done ? <CheckCircle2 size={16} aria-hidden /> : <Circle size={16} aria-hidden />}
        {step.done ? <span>{step.label}</span> : <Link href={step.href} aria-current={step === next ? "step" : undefined}>{step.label}</Link>}
        <span className="screen-reader-only">{step.done ? "feito" : step === next ? "próximo" : "pendente"}</span>
      </li>)}
    </ol>}
    {next && <Link className="button-primary" href={next.href}>Ir para: {next.label}</Link>}
  </section>;
}
