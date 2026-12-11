import { ArrowRight, CheckCircle2, Circle } from "lucide-react";
import Link from "next/link";
import type { OperatorApplicationWorkflowStep } from "@/lib/workflow/operator-application";
import type { StoreSaleStep } from "@/lib/workflow/store-sale";
import { formatDay } from "@/lib/ui/labels";

export function SaleNextAction({ step }: { step: StoreSaleStep }) {
  return <section className="chronicle-widget request-next-action" aria-label="Próxima ação">
    <div className="request-next-content">
      <h2>{step.title}</h2>
      <p>{step.description}</p>
      {(step.owner || step.deadline) && <dl>
        {step.owner && <div><dt>Responsável</dt><dd>{step.owner}</dd></div>}
        {step.deadline && <div><dt>Prazo</dt><dd><time dateTime={step.deadline}>{formatDay(step.deadline)}</time></dd></div>}
      </dl>}
    </div>
    {step.action && <Link className="chronicle-button" data-primary href={step.action.href}>{step.action.label}<ArrowRight size={16} aria-hidden /></Link>}
  </section>;
}

/**
 * Highlights the first pending step of an operator request. Some steps do not have a local action.
 */
export function NextStepCard({ steps, closed = false, emptyText = "Não há nenhuma ação pendente nesta venda." }: { steps: OperatorApplicationWorkflowStep[]; closed?: boolean; emptyText?: string }) {
  const next = steps.find((step) => !step.done);
  return <section className={`detail-card next-step-card${closed ? " is-closed" : ""}`} aria-label="Próximo passo">
    <h2>{closed ? "Fluxo encerrado" : next ? `Próximo passo: ${next.label}` : "Tudo pronto nesta venda"}</h2>
    {next?.owner && <p><strong>Quem precisa agir:</strong> {next.owner}</p>}
    {next && <p>{next.hint}</p>}
    {!next && <p>{emptyText}</p>}
    {steps.length > 1 && <ol className="next-step-list">
      {steps.map((step) => <li key={step.key} className={step.done ? "is-done" : step === next ? "is-next" : ""}>
        {step.done ? <CheckCircle2 size={16} aria-hidden /> : <Circle size={16} aria-hidden />}
        {step.done || !step.href ? <span aria-current={!step.done && step === next ? "step" : undefined}>{step.label}</span> : <Link href={step.href} aria-current={step === next ? "step" : undefined}>{step.label}</Link>}
        <span className="screen-reader-only">{step.done ? "feito" : step === next ? "próximo" : "pendente"}</span>
      </li>)}
    </ol>}
    {next?.href && <Link className="button-primary" href={next.href}>Ir para: {next.label}</Link>}
  </section>;
}
