import Link from "next/link";
import { advanceProgress, advanceSteps, INSTALLMENTS_NOTE } from "@/lib/store/advance-progress.mjs";
import { STORE_PAYOUT_STATUS, formatCents, formatDateTime } from "@/lib/ui/labels";
import "./store-extras.css";

type Sale = { status: string; entry_cents: number; entry_status: string; entry_charge_method?: string | null; sale_amount_cents: number; commission_cents: number };
type Payout = { id: string; status: string; amount_cents: number; created_at: string; approved_at: string | null; completed_at: string | null };

/** Compact explanation of the store's advance for one sale, from the real records. It is not the customer's billing and shows no balance. */
export function AdvanceCard({ sale, contract, payout, protocol, hasPayoutAccount, unavailable = false }: { sale: Sale; contract: { status: string } | null; payout: Payout | null; protocol: string; hasPayoutAccount: boolean; unavailable?: boolean }) {
  if (unavailable) return <section className="detail-card scroll-mt-24" id="antecipacao"><h2>Antecipação desta venda</h2><p className="panel-error" role="alert">Não foi possível consultar a antecipação agora. Atualize a página para tentar de novo.</p></section>;
  const progress = advanceProgress({ sale, contract, payout, hasPayoutAccount });
  const steps = advanceSteps({ sale, contract, payout });
  const current = steps.findIndex((step) => !step.done);
  const expected = Number(sale.sale_amount_cents) - Number(sale.commission_cents);
  const value = payout ? Number(payout.amount_cents) : expected;
  const cancelled = sale.status === "cancelled" || payout?.status === "cancelled";
  const difference = !cancelled && payout ? value - expected : 0;
  const historyHref = `/loja/repasses?${new URLSearchParams({ origem: "antecipacao", q: protocol })}#extrato`;
  const status = payout ? STORE_PAYOUT_STATUS[payout.status]?.label ?? payout.status : "Ainda não gerada";
  return <section className="detail-card scroll-mt-24" id="antecipacao" aria-labelledby="advance-title">
    <h2 id="advance-title">Antecipação desta venda</h2>
    <p>O que a loja recebe por esta venda. Não depende de o cliente pagar todas as parcelas.</p>
    <dl className="detail-data-grid">
      <div><dt>Situação</dt><dd><strong>{progress.situation}</strong></dd></div>
      <div><dt>Valor bruto da venda</dt><dd>{formatCents(Number(sale.sale_amount_cents))}</dd></div>
      <div><dt>Comissão aplicada</dt><dd>{formatCents(Number(sale.commission_cents))}</dd></div>
      {!cancelled && <div><dt>{payout?.status === "completed" ? "Valor enviado" : "Valor previsto"}</dt><dd><strong>{formatCents(value)}</strong><small className="block text-muted">{payout ? status : "Valor da venda menos a comissão; só vira antecipação depois do aceite e da entrada."}</small></dd></div>}
      {difference !== 0 && <div><dt>Líquido previsto pela venda</dt><dd>{formatCents(expected)}</dd></div>}
      {payout && <div><dt>Referência da antecipação</dt><dd className="break-all"><code>{payout.id}</code></dd></div>}
      <div><dt>Próximo passo</dt><dd>{progress.next}</dd></div>
      <div><dt>{payout?.status === "completed" ? "Envio" : "Por que está assim"}</dt><dd>{payout?.status === "completed" && payout.completed_at ? `Transferência concluída em ${formatDateTime(payout.completed_at)}.` : progress.why}</dd></div>
    </dl>
    {difference !== 0 && <p className="info-banner" role="status">Diferença de {formatCents(Math.abs(difference))} {difference < 0 ? "a menos" : "a mais"} em relação ao líquido da venda. Confira o registro no extrato.</p>}
    {payout && <p><Link className="table-link" href={historyHref}>Ver antecipação no extrato</Link></p>}
    <ol className="ps-steps" aria-label="Andamento da antecipação">{steps.map((step, index) => <li key={step.key} className={step.done ? "is-done" : step.key === "transfer" && (payout?.status === "cancelled" || sale.status === "cancelled") ? "is-bad" : index === current ? "is-now" : undefined}><i aria-hidden /><span>{step.label}</span><small>{step.done ? "feito" : index === current ? "aguardando" : ""}</small></li>)}</ol>
    <p className="status-explainer">{INSTALLMENTS_NOTE}</p>
  </section>;
}
