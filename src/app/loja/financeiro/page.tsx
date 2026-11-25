import type { Metadata } from "next";
import Link from "next/link";
import { FinanceHeading, FinanceSummary, FinanceTools } from "@/components/finance-workspace";
import { ErrorNote } from "@/components/ui";
import { requireStoreAny } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { cashDay, sumTotals, type DailyCash } from "@/lib/store/daily-cash";
import type { Database } from "@/lib/supabase/database.types";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";

export const metadata: Metadata = { title: "Financeiro da unidade · CredMaisPay" };

export default async function StoreFinancePage({ searchParams }: { searchParams?: Promise<{ dia?: string }> } = {}) {
  const { client, storeId, storeName, membership, unit } = await requireStoreAny(["repasses_ler", "caixa_ler", "financeiro_ler"]);
  const canReadPayouts = storeCan(membership, "repasses_ler");
  const canReadCash = storeCan(membership, "caixa_ler");
  const canReadReports = storeCan(membership, "financeiro_ler");
  const requestedDay = (await searchParams)?.dia;
  const day = cashDay(requestedDay);
  const today = todayInBrazil();
  const [payouts, movement] = await Promise.all([
    canReadPayouts ? client.rpc("payout_summary", { p_store_id: storeId }) : { data: null, error: null },
    canReadCash ? client.rpc("store_daily_cash", { p_store_id: storeId, p_day: day }) : { data: null, error: null },
  ]);
  const payoutRows = !payouts.error && Array.isArray(payouts.data) ? payouts.data as Database["public"]["Functions"]["payout_summary"]["Returns"] : null;
  const cash = !movement.error ? movement.data as DailyCash | null : null;
  const byStatus = new Map((payoutRows ?? []).map((row) => [row.status, row]));
  const amount = (status: string) => Number(byStatus.get(status)?.amount_cents ?? 0);
  const payoutAmount = (value: number) => payoutRows ? formatCents(value) : "Indisponível";
  const cashAmount = (value?: number) => value == null ? "Indisponível" : formatCents(Number(value));
  const paidToCredMais = cash?.agreement_installments && Array.isArray(cash.entries) && Array.isArray(cash.installments)
    ? sumTotals([...cash.entries, ...cash.installments, cash.agreement_installments])
    : null;
  const cashHref = `/loja/caixa?dia=${day}`;
  const creditsHref = `/loja/repasses?credito=${day}#credito`;
  const payoutHref = (status: string) => `/loja/repasses?${new URLSearchParams({ filtro: status, voltarDia: day })}#extrato`;
  const canCompareUnits = unit?.multi && membership.role === "store_admin";

  return <div className="page-content ob-page">
    <FinanceHeading title="Financeiro da unidade" description={storeName}>
      {canCompareUnits && <Link className="button-secondary" href={`/unidades/resumo?${new URLSearchParams({ unidade: storeId, de: day, ate: day })}`}>Resumo das unidades neste dia</Link>}
    </FinanceHeading>
    {canReadPayouts && <section className="store-report-section" aria-labelledby="finance-payout-title">
      <div className="ob-head"><div><h2 id="finance-payout-title">Repasses da unidade</h2><p>Posição atual dos envios e total creditado no histórico.</p></div></div>
      {!payoutRows && <ErrorNote retry>Não foi possível consultar os repasses.</ErrorNote>}
      <FinanceSummary label="Repasses da unidade" metrics={[
        { label: "Em aprovação", value: payoutAmount(amount("awaiting_approval")), detail: "A CredMaisPay está conferindo a venda.", href: payoutHref("aprovacao") },
        { label: "Liberados ou em envio", value: payoutAmount(amount("pending") + amount("processing")), detail: "A transferência ainda aguarda confirmação.", href: payoutHref("receber") },
        { label: "Envios em revisão", value: payoutAmount(amount("failed")), detail: "A CredMaisPay está verificando o envio.", href: payoutHref("revisao") },
        { label: "Confirmados na conta", value: payoutAmount(amount("completed")), detail: "Total creditado em todo o histórico.", href: payoutHref("concluidos") },
      ]} />
    </section>}
    {canReadCash && <section className="store-report-section" aria-labelledby="finance-cash-title">
      <div className="ob-head"><div><h2 id="finance-cash-title">Movimento de {formatDay(day)}</h2><p>{day === today ? "Hoje, valores parciais." : "Horário de Brasília."}</p></div><Link className="button-secondary" href={cashHref}>Conferir ou trocar o dia</Link></div>
      {requestedDay && requestedDay !== day && <p className="info-banner" role="status">Data inválida ou futura. Mostrando hoje.</p>}
      {(!cash?.sales || !cash.retail_sales || (canReadPayouts && !cash.payouts_completed) || !paidToCredMais) && <ErrorNote retry>Parte dos valores do movimento está indisponível.</ErrorNote>}
      <FinanceSummary label="Movimento do dia consultado" metrics={[
        { label: "Recebido no balcão", value: cashAmount(cash?.retail_sales?.amount_cents), detail: "Vendas pagas diretamente à loja.", href: `${cashHref}#vendas-loja` },
        ...(canReadPayouts ? [{ label: "Repasses creditados no dia", value: cashAmount(cash?.payouts_completed?.amount_cents), detail: "Pela data em que o envio foi concluído.", href: creditsHref }] : []),
        { label: "Pago à CredMaisPay", value: cashAmount(paidToCredMais?.amount_cents), detail: "Entradas e parcelas pagas pelos clientes.", href: `${cashHref}#recebimentos` },
        { label: "Vendas no crediário", value: cashAmount(cash?.sales?.amount_cents), detail: "Valor bruto das vendas concluídas no dia.", href: `${cashHref}#conferencia` },
      ]} />
    </section>}
    <FinanceTools title="Ferramentas financeiras" items={[
      ...(canReadPayouts ? [{ label: "Planejar caixa", description: "Veja por dia ou semana os repasses em aprovação, liberados e confirmados.", href: `/loja/repasses?mes=${day.slice(0, 7)}#calendario` }] : []),
      ...(storeCan(membership, "propostas_ler") ? [{ label: "Conferir minhas vendas", description: "Abra uma venda concluída para conferir o valor, a comissão e o repasse.", href: "/loja/solicitacoes?filtro=vendidas" }] : []),
      ...(storeCan(membership, "propostas_criar") ? [{ label: "Simular margem e pagamentos", description: "Confira condições de crediário, Pix e cartão para uma venda.", href: "/loja/simulador#comparar-recebimentos" }] : []),
      ...(storeCan(membership, "mensalidade_ler") ? [{ label: "Consultar mensalidade e adesão", description: "Veja cobranças e o histórico de pagamentos.", href: "/loja/mensalidade" }] : []),
      ...(canReadReports ? [{ label: "Desempenho da loja", description: "Compare vendas, conversão e ticket médio por período.", href: "/loja/relatorios#resultados" },
        { label: "Consultar clientes em atraso", description: "Oriente clientes com parcelas vencidas a usar o app.", href: "/loja/cobrancas" }] : []),
      ...(membership.role === "store_admin" ? [{ label: "Acompanhar metas de vendas", description: "Consulte o avanço da meta mensal da loja e da equipe.", href: "/loja/desempenho#metas" }] : []),
    ]} />
  </div>;
}
