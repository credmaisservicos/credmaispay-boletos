import { ChartColumn, Download, RefreshCw, TrendingDown } from "lucide-react";
import { AdminAlert, AdminEmpty, AdminMetric, AdminMetrics, AdminPanel, AdminScreen, AdminTable, AdminTool, AdminToolbar, AdminToolSeparator } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { AGING_BUCKETS, agingBuckets, creditSla, fpdBy, type FirstInstallment } from "@/lib/operator/board-indicators";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";

const percent = (value: number | null) => value === null ? "—" : `${(value * 100).toFixed(1).replace(".", ",")}%`;
const monthLabel = (key: string) => { const [year, month] = key.split("-"); return `${month}/${year}`; };
// shortcut: reads up to 5 000 rows per table and computes in the page; move to a SQL view when the portfolio grows past that.
const LIMIT = 5000;

export default async function PortfolioRiskPage() {
  const { client } = await requireOperator();
  const today = todayInBrazil();
  const matured = todayInBrazil(-30);
  const since30 = `${todayInBrazil(-30)}T00:00:00-03:00`;
  const sinceYear = `${todayInBrazil(-365)}T00:00:00-03:00`;

  const [firsts, open, sales, stores, submissions, decisions] = await Promise.all([
    client.from("installments").select("sale_id, store_id, due_on, status, paid_at, amount_cents").eq("installment_number", 1).lte("due_on", matured).limit(LIMIT),
    client.from("installments").select("due_on, amount_cents").not("status", "in", "(paid,cancelled)").lt("due_on", today).limit(LIMIT),
    client.from("sales").select("id, created_at").gte("created_at", sinceYear).limit(LIMIT),
    client.from("stores").select("id, name").limit(LIMIT),
    client.from("applications").select("id, submitted_at").gte("submitted_at", since30).limit(LIMIT),
    client.from("application_decisions").select("application_id, created_at").gte("created_at", since30).limit(LIMIT),
  ]);
  const failed = [firsts, open, sales, stores, submissions, decisions].some((result) => result.error);

  const firstRows = (firsts.data ?? []) as FirstInstallment[];
  const saleMonth = new Map((sales.data ?? []).map((sale) => [sale.id as string, String(sale.created_at).slice(0, 7)]));
  const storeName = new Map((stores.data ?? []).map((store) => [store.id as string, store.name as string]));
  const overall = fpdBy(firstRows, today, () => "all")[0] ?? null;
  const bySafra = fpdBy(firstRows.filter((item) => saleMonth.has(item.sale_id)), today, (item) => saleMonth.get(item.sale_id)!).sort((a, b) => b.key.localeCompare(a.key)).slice(0, 12);
  const byStore = fpdBy(firstRows, today, (item) => item.store_id).filter((row) => row.total >= 3).sort((a, b) => b.rate - a.rate).slice(0, 10);
  const aging = agingBuckets(open.data ?? [], today);
  const overdueCents = aging.reduce((total, row) => total + row.cents, 0);
  const overdueCount = aging.reduce((total, row) => total + row.count, 0);
  const sla = creditSla(submissions.data ?? [], decisions.data ?? []);

  return <AdminScreen>
    <AdminToolbar eyebrow="Controle › Diretoria" title="Risco da carteira" subtitle="Inadimplência na 1ª parcela (FPD 30), atraso por faixa e prazo do crédito">
      <AdminTool primary icon={<TrendingDown />} label="Safra" href="/operador/safra" />
      <AdminTool icon={<ChartColumn />} label="Indicadores" href="/operador/indicadores" />
      <AdminToolSeparator />
      <AdminTool icon={<Download />} label="Carteira vencida" href="/operador/vencidas/exportar" download />
      <AdminTool icon={<RefreshCw />} label="Atualizar" href="/operador/indicadores/risco" />
    </AdminToolbar>
    {failed ? <AdminAlert tone="danger">Não foi possível carregar o risco da carteira. Atualize a página para tentar novamente.</AdminAlert> : <>
    <AdminMetrics>
      <AdminMetric label="FPD 30 (geral)" value={overall ? percent(overall.rate) : "—"} hint={overall ? `${overall.defaults} de ${overall.total} primeiras parcelas vencidas há 30+ dias` : "Sem primeiras parcelas maduras"} />
      <AdminMetric label="Carteira vencida" value={formatCents(overdueCents)} hint={`${overdueCount} parcela(s) em aberto`} />
      <AdminMetric label="Acima de 90 dias" value={formatCents(aging.at(-1)?.cents ?? 0)} hint={`${aging.at(-1)?.count ?? 0} parcela(s)`} />
      <AdminMetric label="Crédito dentro de 2 h" value={percent(sla.rate)} hint={sla.decided ? `${sla.withinTarget} de ${sla.decided} decididas · mediana ${sla.medianMinutes} min` : "Sem decisões nos últimos 30 dias"} />
    </AdminMetrics>

    <AdminPanel title="Atraso por faixa" description="Parcelas em aberto depois do vencimento, pelo número de dias em atraso.">
      <AdminTable label="Carteira vencida por faixa"><thead><tr><th>Faixa</th><th>Parcelas</th><th>Valor</th><th>Participação</th></tr></thead>
        <tbody>{aging.map((row) => <tr key={row.key}><td>{row.label}</td><td>{row.count}</td><td>{formatCents(row.cents)}</td><td>{overdueCents ? percent(row.cents / overdueCents) : "—"}</td></tr>)}</tbody>
        <tfoot><tr><td>Total</td><td>{overdueCount}</td><td>{formatCents(overdueCents)}</td><td>{overdueCents ? "100%" : "—"}</td></tr></tfoot></AdminTable>
    </AdminPanel>

    <div className="a2-two-column">
      <AdminPanel title="FPD 30 por safra" description="Mês da venda · primeiras parcelas que venceram há 30 dias ou mais.">
        {bySafra.length === 0 ? <AdminEmpty title="Ainda sem safras maduras" description="A primeira parcela precisa ter vencido há pelo menos 30 dias." />
          : <AdminTable label="FPD por safra"><thead><tr><th>Safra</th><th>Vendas</th><th>Sem pagar em 30 dias</th><th>FPD</th></tr></thead>
            <tbody>{bySafra.map((row) => <tr key={row.key}><td>{monthLabel(row.key)}</td><td>{row.total}</td><td>{row.defaults}</td><td>{percent(row.rate)}</td></tr>)}</tbody></AdminTable>}
      </AdminPanel>
      <AdminPanel title="FPD 30 por loja" description="Lojas com pelo menos 3 vendas maduras, da maior taxa para a menor.">
        {byStore.length === 0 ? <AdminEmpty title="Sem lojas com base suficiente" />
          : <AdminTable label="FPD por loja"><thead><tr><th>Loja</th><th>Vendas</th><th>Sem pagar em 30 dias</th><th>FPD</th></tr></thead>
            <tbody>{byStore.map((row) => <tr key={row.key}><td>{storeName.get(row.key) ?? "Loja"}</td><td>{row.total}</td><td>{row.defaults}</td><td>{percent(row.rate)}</td></tr>)}</tbody></AdminTable>}
      </AdminPanel>
    </div>
    <p className="a2-helptext">FPD 30: a primeira parcela não foi paga em até 30 dias do vencimento. Faixas de atraso: {AGING_BUCKETS.map((bucket) => bucket.label).join(", ")}. Prazo do crédito: primeira decisão em até 2 horas após o envio, nos últimos 30 dias.</p></>}
  </AdminScreen>;
}
