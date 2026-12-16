import { AdminCsvButton } from "@/components/operator/admin-csv-button";
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { selectAllPages } from "@/lib/queries/batch";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { formatCents } from "@/lib/ui/labels";
import { readVintageFilter, readVintageRows, vintageDefaultRate } from "@/lib/operator/vintage";
import "./operator-vintage.css";

const percentage = (part: number, total: number) => total ? Math.round(part / total * 1000) / 10 : 0;
const decimal = (part: number, total: number) => String(percentage(part, total)).replace(".", ",");
const csvMoney = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const monthLabel = (value: string) => new Intl.DateTimeFormat("pt-BR", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`));

export default async function VintagePage({ searchParams }: { searchParams: Promise<{ loja?: string; segmento?: string; vendedor?: string }> }) {
  const { client, membership } = await requireOperator();
  const filters = readVintageFilter(await searchParams);
  const [report, { data: stores, error: storesError }, agentsResult] = await Promise.all([
    filters.valid ? client.rpc("vintage_installment_defaults", { p_store_id: filters.store, p_segment: filters.segment, p_agent_id: filters.seller }) : null,
    loadOperatorStoreOptions(client, "materials"),
    selectAllPages<{ user_id: string; full_name: string }>((from, to) => client.from("field_agents").select("user_id,full_name").order("user_id").range(from, to), Infinity),
  ]);
  const agents = agentsResult.data ?? [];
  const rows = report?.error ? null : readVintageRows(report?.data);
  const data = rows ?? [];
  const totals = data.reduce((sum, row) => ({ sales: sum.sales + row.sales, financed: sum.financed + row.financed_cents, paid: sum.paid + row.paid_cents, late30: sum.late30 + row.late30_cents, late90: sum.late90 + row.late90_cents }), { sales: 0, financed: 0, paid: 0, late30: 0, late90: 0 });
  const storeName = (stores ?? []).find((item) => item.id === filters.store)?.name;
  const sellerName = agents.find((item) => item.user_id === filters.seller)?.full_name;
  const segments = Object.entries(STORE_SEGMENTS).sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  const sellers = [...agents].sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-BR") || a.user_id.localeCompare(b.user_id));
  const scope = [storeName, filters.segment && STORE_SEGMENTS[filters.segment], sellerName].filter(Boolean).join(" · ");
  const csvRows = [["Mês da venda", "Vendas", "Parcelado (R$)", "Pago (R$)", "30+ dias (R$)", "60+ dias (R$)", "90+ dias (R$)", "FPD", "1ª parcelas observadas", "1ª parcelas em atraso", "1ª parcelas sem evidência", "SPD", "2ª parcelas observadas", "2ª parcelas em atraso", "2ª parcelas sem evidência"],
    ...data.map((row) => [row.month.slice(0, 7), String(row.sales), csvMoney(row.financed_cents), csvMoney(row.paid_cents), csvMoney(row.late30_cents), csvMoney(row.late60_cents), csvMoney(row.late90_cents), vintageDefaultRate(row.first_late, row.first_observed) ?? "", String(row.first_observed), String(row.first_late), String(row.first_unverified), vintageDefaultRate(row.second_late, row.second_observed) ?? "", String(row.second_observed), String(row.second_late), String(row.second_unverified)])];

  return <AdminScreen>
    <AdminHeading eyebrow="Crédito · Desempenho" title="Inadimplência por safra" description="Compare o atraso das parcelas por mês de venda. O relatório cobre até 18 meses." actions={operatorCan(membership.operator_role, "finance") && data.length > 0 ? <AdminCsvButton filename="inadimplencia-por-safra.csv" label="Exportar CSV" rows={csvRows} /> : undefined} />
    <AdminPanel title="Recorte do relatório" description="Aplique os filtros para comparar lojas, segmentos ou vendedores.">
      <form method="get" className="a2-vintage-filters">
        <label>Loja<select name="loja" defaultValue={filters.store ?? ""}><option value="">Todas as lojas</option>{filters.store && !storeName && <option value={filters.store}>Loja selecionada</option>}{(stores ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Segmento<select name="segmento" defaultValue={filters.segment ?? ""}><option value="">Todos os segmentos</option>{segments.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Vendedor de rua<select name="vendedor" defaultValue={filters.seller ?? ""}><option value="">Todos os vendedores</option>{filters.seller && !sellerName && <option value={filters.seller}>Vendedor selecionado</option>}{sellers.map((item) => <option key={item.user_id} value={item.user_id}>{item.full_name}</option>)}</select></label>
        <button className="a2-button is-primary" type="submit">Aplicar filtros</button>
      </form>
    </AdminPanel>
    {!filters.valid && <AdminAlert tone="warning">Confira os filtros selecionados.</AdminAlert>}{rows === null && filters.valid && <AdminAlert tone="danger">Não foi possível calcular as safras. Atualize a página para tentar novamente.</AdminAlert>}
    {storesError && <AdminAlert tone="warning">As opções de lojas estão indisponíveis.</AdminAlert>}{agentsResult.error && <AdminAlert tone="warning">As opções de vendedores estão indisponíveis.</AdminAlert>}
    {rows !== null && <>
      <AdminMetrics><AdminMetric label="Parcelado no período" value={formatCents(totals.financed)} hint={`${totals.sales} vendas · ${data.length} meses`} /><AdminMetric label="Pago até hoje" value={`${decimal(totals.paid, totals.financed)}%`} hint={formatCents(totals.paid)} /><AdminMetric label="Atraso de 30+ dias" value={`${decimal(totals.late30, totals.financed)}%`} hint={formatCents(totals.late30)} /><AdminMetric label="Atraso de 90+ dias" value={`${decimal(totals.late90, totals.financed)}%`} hint={formatCents(totals.late90)} /></AdminMetrics>
      <AdminPanel title="Atraso por mês de venda" description={`${scope ? `${scope} · ` : "Todas as lojas · "}Percentual calculado sobre o valor parcelado em cada safra.`}>
        {data.length === 0 ? <AdminEmpty title="Sem vendas parceladas neste recorte" description="Quando houver vendas no período, os indicadores mensais aparecerão aqui." /> : <AdminTable label="Atraso por safra"><thead><tr><th>Mês da venda</th><th>Vendas</th><th>Parcelado</th><th>Pago</th><th>30+ dias</th><th>60+ dias</th><th>90+ dias</th></tr></thead><tbody>{data.map((row) => <tr key={row.month}>
          <th scope="row">{monthLabel(row.month)}</th><td>{row.sales}</td><td>{formatCents(row.financed_cents)}</td><td>{decimal(row.paid_cents, row.financed_cents)}%</td>
          {[row.late30_cents, row.late60_cents, row.late90_cents].map((value, index) => <td key={index}><AdminBadge tone={percentage(value, row.financed_cents) >= 10 ? "danger" : percentage(value, row.financed_cents) >= 5 ? "warning" : "success"}>{decimal(value, row.financed_cents)}%</AdminBadge><span className="a2-vintage-subvalue">{formatCents(value)}</span></td>)}
        </tr>)}</tbody></AdminTable>}
      </AdminPanel>
      {data.length > 0 && <AdminPanel title="Atraso nas duas primeiras parcelas" description="FPD e SPD contam parcelas cujo vencimento já passou sem pagamento registrado."><AdminTable label="Indicadores de atraso nas primeiras parcelas"><thead><tr><th>Mês da venda</th><th>FPD · primeira parcela</th><th>SPD · segunda parcela</th></tr></thead><tbody>{data.map((row) => <tr key={row.month}><th scope="row">{monthLabel(row.month)}</th>{([[row.first_late, row.first_observed, row.first_unverified], [row.second_late, row.second_observed, row.second_unverified]] as const).map(([late, observed, unknown], index) => <td key={index}><strong>{vintageDefaultRate(late, observed) ?? "Sem base observada"}</strong>{observed > 0 && <span className="a2-vintage-subvalue">{late} em atraso de {observed} observada(s)</span>}{unknown > 0 && <span className="a2-vintage-subvalue">{unknown} sem evidência suficiente</span>}</td>)}</tr>)}</tbody></AdminTable></AdminPanel>}
      <AdminAlert tone="info">Safras recentes ainda não tiveram tempo de atingir 60 ou 90 dias de atraso. Compare meses com a mesma idade.</AdminAlert>
    </>}
  </AdminScreen>;
}
