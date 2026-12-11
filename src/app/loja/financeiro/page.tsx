import type { Metadata } from "next";
import Link from "next/link";
import { FinanceHeading, FinanceSummary, FinanceTools } from "@/components/finance-workspace";
import { ErrorNote } from "@/components/ui";
import { requireStoreAny } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { financePeriod } from "@/lib/store/daily-cash";
import type { Database } from "@/lib/supabase/database.types";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";

export const metadata: Metadata = { title: "Financeiro da unidade · CredMaisPay" };

export default async function StoreFinancePage({ searchParams }: { searchParams: Promise<{ de?: string; ate?: string; dia?: string }> }) {
  const { client, storeId, storeName, membership, unit } = await requireStoreAny(["repasses_ler", "caixa_ler", "financeiro_ler"]);
  const canReadPayouts = storeCan(membership, "repasses_ler");
  const canReadCash = storeCan(membership, "caixa_ler");
  const canReadReports = storeCan(membership, "financeiro_ler");
  const today = todayInBrazil();
  const { from, to: day, invalid } = financePeriod(await searchParams, today);
  const oneDay = from === day;
  const [payouts, movement] = await Promise.all([
    canReadPayouts ? client.rpc("payout_summary", { p_store_id: storeId }) : { data: null, error: null },
    canReadCash ? client.rpc("store_finance_period", { p_from: from, p_to: day }) : { data: null, error: null },
  ]);
  const payoutRows = !payouts.error && Array.isArray(payouts.data) ? payouts.data as Database["public"]["Functions"]["payout_summary"]["Returns"] : null;
  const cashRows = !movement.error && Array.isArray(movement.data) ? movement.data : [];
  const cash = cashRows.find(row => row.period === "current" && row.starts_on === from && row.ends_on === day);
  const previous = cashRows.find(row => row.period === "previous");
  const byStatus = new Map((payoutRows ?? []).map((row) => [row.status, row]));
  const amount = (status: string) => Number(byStatus.get(status)?.amount_cents ?? 0);
  const payoutAmount = (value: number) => payoutRows ? formatCents(value) : "Indisponível";
  const known = (value: number | null | undefined): value is number => typeof value === "number" && Number.isSafeInteger(value);
  const cashAmount = (value: number | null | undefined) => known(value) ? formatCents(value) : "Indisponível";
  const comparison = (current: number | null | undefined, earlier: number | null | undefined) => {
    if (!known(earlier)) return "Período anterior indisponível.";
    const change = known(current) && current !== earlier ? ` · ${formatCents(Math.abs(current - earlier))} ${current > earlier ? "a mais" : "a menos"}` : "";
    return `Anterior ${formatCents(earlier)}${change}`;
  };
  const cashHref = `/loja/caixa?dia=${day}`;
  const creditsHref = `/loja/repasses?credito=${day}#credito`;
  const payoutHref = (status: string) => `/loja/repasses?${new URLSearchParams({ filtro: status, voltarDia: day })}#extrato`;
  const canCompareUnits = unit?.multi && membership.role === "store_admin";

  return <div className="chronicle-page finance-module">
    <FinanceHeading chronicle title="Financeiro da unidade" description={storeName}>
      {canCompareUnits && <Link className="button-secondary" href={`/unidades/resumo?${new URLSearchParams({ unidade: storeId, de: from, ate: day })}`}>Resumo das unidades no período</Link>}
    </FinanceHeading>
    {canReadCash && <section className="chronicle-widget" aria-label="Período do movimento">
      <form className="finance-period" method="get" action="/loja/financeiro">
        <label className="store-filter-field">Data inicial<input type="date" name="de" defaultValue={from} max={today} required /></label>
        <label className="store-filter-field">Data final<input type="date" name="ate" defaultValue={day} max={today} required /></label>
        <button className="chronicle-button" data-primary type="submit">Aplicar período</button>
      </form>
    </section>}
    {canReadPayouts && <section className="chronicle-widget store-report-section" aria-labelledby="finance-payout-title">
      <div className="chronicle-widget-header"><div><h2 id="finance-payout-title">Antecipações da unidade</h2><p>Posição atual dos envios e total creditado no histórico.</p></div></div>
      {!payoutRows && <ErrorNote retry>Não foi possível consultar as antecipações.</ErrorNote>}
      <FinanceSummary label="Antecipações da unidade" metrics={[
        { label: "Em aprovação", value: payoutAmount(amount("awaiting_approval")), detail: "A CredMaisPay está conferindo a venda.", href: payoutHref("aprovacao") },
        { label: "Liberados ou em envio", value: payoutAmount(amount("pending") + amount("processing")), detail: "A transferência ainda aguarda confirmação.", href: payoutHref("receber") },
        { label: "Envios em revisão", value: payoutAmount(amount("failed")), detail: "A CredMaisPay está verificando o envio.", href: payoutHref("revisao") },
        { label: "Confirmados na conta", value: payoutAmount(amount("completed")), detail: "Total creditado em todo o histórico.", href: payoutHref("concluidos") },
      ]} />
    </section>}
    {canReadCash && <section className="chronicle-widget store-report-section" aria-labelledby="finance-cash-title">
      <div className="chronicle-widget-header"><div><h2 id="finance-cash-title">Movimento do período</h2>
        <p>{oneDay ? formatDay(day) : `${formatDay(from)} a ${formatDay(day)}`}{day === today && " · Hoje, valores parciais"}</p>
      </div><Link className="button-secondary" href={cashHref}>{oneDay ? "Conferir o caixa do dia" : "Conferir o caixa do último dia"}</Link></div>
      {invalid && <p className="info-banner" role="status">Período inválido. Mostrando o mês atual.</p>}
      {previous && <p>Período anterior de {formatDay(previous.starts_on)} a {formatDay(previous.ends_on)}, no horário de Brasília.</p>}
      {(!cash || !previous || !known(cash.retail_cents) || !known(cash.sales_cents) || !known(cash.paid_cents) || (canReadPayouts && !known(cash.payout_cents))) && <ErrorNote retry>Parte dos valores do movimento está indisponível.</ErrorNote>}
      <FinanceSummary label="Movimento do período consultado" metrics={[
        { label: "Recebido no balcão", value: cashAmount(cash?.retail_cents), detail: comparison(cash?.retail_cents, previous?.retail_cents), href: oneDay ? `${cashHref}#vendas-loja` : undefined },
        ...(canReadPayouts ? [{ label: "Antecipações creditadas", value: cashAmount(cash?.payout_cents), detail: comparison(cash?.payout_cents, previous?.payout_cents), href: oneDay ? creditsHref : undefined }] : []),
        { label: "Pago à CredMaisPay", value: cashAmount(cash?.paid_cents), detail: comparison(cash?.paid_cents, previous?.paid_cents), href: oneDay ? `${cashHref}#recebimentos` : undefined },
        { label: "Vendas no crediário", value: cashAmount(cash?.sales_cents), detail: comparison(cash?.sales_cents, previous?.sales_cents), href: oneDay ? `${cashHref}#conferencia` : undefined },
      ]} />
    </section>}
    <FinanceTools title="Ferramentas financeiras" items={[
      ...(canReadPayouts || storeCan(membership, "mensalidade_ler") || storeCan(membership, "consultas_recarregar") ? [{ label: "Projeção de caixa", description: "Planeje antecipações e cobranças da unidade por dia ou semana.", href: "/loja/financeiro/projecao" }] : []),
      ...(canReadPayouts ? [{ label: "Calendário de antecipações", description: "Confira valores em aprovação, liberados e confirmados.", href: `/loja/repasses?mes=${day.slice(0, 7)}#calendario` }] : []),
      ...(storeCan(membership, "propostas_ler") ? [{ label: "Conferir minhas vendas", description: "Abra uma venda concluída para conferir o valor, a comissão e a antecipação.", href: "/loja/solicitacoes?filtro=vendidas" }] : []),
      ...(storeCan(membership, "mensalidade_ler") ? [{ label: "Consultar mensalidade e adesão", description: "Veja cobranças e o histórico de pagamentos.", href: "/loja/mensalidade" }] : []),
      ...(canReadReports ? [{ label: "Desempenho da loja", description: "Compare vendas, conversão e ticket médio por período.", href: "/loja/relatorios#resultados" },
        { label: "Metas da unidade", description: "Acompanhe as metas de vendas e aprovação por competência.", href: "/loja/financeiro/metas" },
        { label: "Consultar clientes em atraso", description: "Oriente clientes com parcelas vencidas a usar o app.", href: "/loja/cobrancas" }] : []),
    ]} />
  </div>;
}
