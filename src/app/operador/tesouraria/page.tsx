import Link from "next/link";
import { SegmentBar } from "@/components/charts";
import { requireOperatorPermission } from "@/lib/operator/context";
import { readOperatorBalance } from "@/lib/operator-modules-balance";
import { operatorMonthRange } from "@/lib/operator-modules";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { ErrorNote } from "@/components/ui";

type Treasury = { received_cents: number; net_cents: number; receipt_fees_cents: number; transfer_fees_cents: number; fees_cents: number; committed_payouts_cents: number; pending_operations: number; pending_transfers: number; charges_cents: number; expenses_planned_cents: number };

/** Treasury: the Asaas balance now, what came in this month (gross, fees, net) and what is already committed. Read only. */
export default async function TreasuryPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { client } = await requireOperatorPermission("finance");
  const params = await searchParams;
  const month = operatorMonthRange(params.mes ?? "") ? params.mes! : todayInBrazil().slice(0, 7);
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
  const [{ data, error }, balance] = await Promise.all([client.rpc("operator_treasury_summary", { p_month: `${month}-01` }), readOperatorBalance()]);
  const summary = data as Treasury | null;
  const committed = summary ? Number(summary.committed_payouts_cents) + Number(summary.expenses_planned_cents) : 0;
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Cobrança e financeiro</p><h1>Tesouraria</h1><p>O saldo no provedor, o que entrou no mês e o que já está comprometido. Esta página só consulta: não transfere nem paga contas.</p></div>
      <div className="inline-actions"><form method="get" className="inline-actions"><label className="screen-reader-only" htmlFor="treasury-month">Mês</label><input id="treasury-month" type="month" name="mes" defaultValue={month} required className="month-input" /><button className="button-secondary">Ver mês</button></form><Link href="/operador/custos" className="button-secondary">Ver custos</Link></div></div>
    <div className="money-hero">
      <div><small>Disponível no Asaas agora</small><strong>{balance.status === "available" ? formatCents(balance.cents) : "—"}</strong>
        <small>{balance.status === "available" ? (balance.environment === "sandbox" ? "Ambiente de testes: saldo sem valor financeiro real." : "Consultado agora no provedor.") : balance.status === "unconfigured" ? "Asaas não configurado ou desativado." : "Saldo indisponível: a consulta falhou. Atualize a página."}</small></div>
      <dl className="money-hero-facts"><div><dt>Comprometido</dt><dd>{summary ? formatCents(committed) : "—"}</dd></div><div className={balance.status === "available" && summary && balance.cents - committed < 0 ? "is-hot" : undefined}><dt>Depois dos compromissos</dt><dd>{balance.status === "available" && summary ? formatCents(balance.cents - committed) : "—"}</dd></div></dl>
    </div>
    {error || !summary ? <ErrorNote>Não foi possível consultar os registros internos.</ErrorNote> : <>
      <div className="closing-band">
        <section className="panel"><SegmentBar title={`Recebimentos de ${monthLabel}`} caption={`${formatCents(Number(summary.received_cents))} brutos registrados em produção`} parts={[
          { label: "Líquido para a CredMaisPay", value: Number(summary.net_cents), display: formatCents(Number(summary.net_cents)), color: "var(--chart-2)" },
          { label: "Tarifas dos recebimentos", value: Number(summary.receipt_fees_cents), display: formatCents(Number(summary.receipt_fees_cents)), color: "var(--chart-3)" },
        ]} /><p className="form-microcopy">Tarifas de transferências do mês: {formatCents(Number(summary.transfer_fees_cents))} · total de tarifas: {formatCents(Number(summary.fees_cents))}.</p></section>
        <section className="panel"><h2 className="closing-title">Situação do provedor</h2><ul className="channel-list">
          <li className={Number(summary.pending_operations) ? "is-off" : undefined}><span>Operações incertas</span><small>{Number(summary.pending_operations)}</small></li>
          <li className={Number(summary.pending_transfers) ? "is-off" : undefined}><span>Transferências em acompanhamento</span><small>{Number(summary.pending_transfers)}</small></li>
        </ul><p className="form-microcopy">Operações incertas são cobranças ou envios cujo resultado o banco ainda não confirmou.</p></section>
      </div>
      <section aria-labelledby="commitments"><div className="watch-head"><h2 id="commitments">Compromissos e projeções</h2><span>Posição atual; despesas pela competência escolhida</span></div>
        <ul className="commit-grid">
          <li><Link href="/operador/repasses"><small>Antecipações a enviar</small><strong>{formatCents(Number(summary.committed_payouts_cents))}</strong><span>A aprovar, na fila, enviando ou com falha</span></Link></li>
          <li><Link href={`/operador/custos?mes=${month}`}><small>Despesas previstas de {monthLabel}</small><strong>{formatCents(Number(summary.expenses_planned_cents))}</strong><span>Lançadas em Custos como previstas</span></Link></li>
          <li className="is-in"><Link href="/operador/cobrancas"><small>Cobranças a receber</small><strong>{formatCents(Number(summary.charges_cents))}</strong><span>Criadas no Asaas sem recebimento registrado</span></Link></li>
        </ul>
        <p className="form-microcopy">Cobranças são projeção e podem exigir conciliação. Tarifas e despesas são da CredMaisPay e não reduzem a antecipação da loja.</p>
      </section>
    </>}
  </div>;
}
