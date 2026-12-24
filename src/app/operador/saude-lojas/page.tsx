import Link from "next/link";
import {
  AdminAlert,
  AdminEmpty,
  AdminHeading,
  AdminMetric,
  AdminMetrics,
  AdminPanel,
  AdminScreen,
  AdminTable,
} from "@/components/operator/admin-ui";
import { AdminCsvButton } from "@/components/operator/admin-csv-button";
import { requireOperator } from "@/lib/operator/context";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { formatCents } from "@/lib/ui/labels";

type Row = {
  store_id: string;
  name: string;
  segment: string | null;
  sales_now: number;
  sales_cents_now: number;
  sales_before: number;
  sales_cents_before: number;
  approved: number;
  rejected: number;
  open_cents: number;
  overdue_cents: number;
  overdue_before_ratio: number | null;
};
const pctText = (value: number) => `${(Math.round(value * 1000) / 10).toLocaleString("pt-BR")}%`;
const csvMoney = (value: number) => (value / 100).toFixed(2).replace(".", ",");
const normalized = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");

export default async function StoresHealthPage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string; ordem?: string; direcao?: string; q?: string; segmento?: string }>;
}) {
  const { client } = await requireOperator();
  const { periodo: daysParam, ordem, direcao, q, segmento } = await searchParams;
  const days = ["30", "90"].includes(daysParam ?? "") ? Number(daysParam) : 30;
  const search = typeof q === "string" ? q.trim().slice(0, 100) : "";
  const [{ data, error }, { data: goalRows }] = await Promise.all([
    client.rpc("stores_health", { p_days: days }),
    client.rpc("operator_store_goals", { p_month: null }),
  ]);
  const goals = new Map(
    ((goalRows ?? []) as { store_id: string; target_cents: number; sold_cents: number }[]).map((row) => [row.store_id, row]),
  );
  const all = ((data ?? []) as Row[]).map((row) => {
    const overdue = Number(row.open_cents) ? Number(row.overdue_cents) / Number(row.open_cents) : 0;
    const before = row.overdue_before_ratio === null ? null : Number(row.overdue_before_ratio);
    const decided = Number(row.approved) + Number(row.rejected);
    return {
      ...row,
      overdue,
      before,
      approval: decided ? Number(row.approved) / decided : null,
      worse: overdue >= 0.1 || (before !== null && overdue - before >= 0.05),
    };
  });
  const segments = [
    ...all
      .reduce((map, row) => {
        const key = row.segment ?? "";
        const entry = map.get(key) ?? { key, stores: 0, sales: 0, approved: 0, rejected: 0, open: 0, overdue: 0 };
        entry.stores += 1;
        entry.sales += Number(row.sales_cents_now);
        entry.approved += Number(row.approved);
        entry.rejected += Number(row.rejected);
        entry.open += Number(row.open_cents);
        entry.overdue += Number(row.overdue_cents);
        return map.set(key, entry);
      }, new Map<string, { key: string; stores: number; sales: number; approved: number; rejected: number; open: number; overdue: number }>())
      .values(),
  ].sort((a, b) => b.sales - a.sales);
  const segmentFilter = segmento !== undefined && segments.some((entry) => entry.key === segmento) ? segmento : "";
  const normalizedSegment = (key: string | null) => (key ? (STORE_SEGMENTS[key] ?? key) : "Sem segmento");
  const rows = all.filter(
    (row) => (!segmentFilter || (row.segment ?? "") === segmentFilter) && normalized(row.name).includes(normalized(search)),
  );
  const sorts: Record<string, (row: (typeof rows)[number]) => number> = {
    vendas: (row) => Number(row.sales_cents_now),
    aprovacao: (row) => row.approval ?? -1,
    aberto: (row) => Number(row.open_cents),
    inadimplencia: (row) => row.overdue,
  };
  const order = typeof ordem === "string" && Object.hasOwn(sorts, ordem) ? ordem : "";
  const direction = direcao === "asc" ? "asc" : "desc";
  const sortState = (key: string) => (order === key ? (direction === "asc" ? "ascending" : "descending") : undefined);
  if (order) rows.sort((a, b) => (direction === "asc" ? 1 : -1) * (sorts[order](a) - sorts[order](b)));
  const keep = { ...(search ? { q: search } : {}), ...(segmentFilter ? { segmento: segmentFilter } : {}) };
  const sortHref = (key: string) =>
    `/operador/saude-lojas?${new URLSearchParams({ ...keep, periodo: String(days), ordem: key, direcao: order === key && direction === "desc" ? "asc" : "desc" })}`;
  const alerts = rows.filter((row) => row.worse).sort((a, b) => b.overdue - a.overdue);
  const csvRows = [
    [
      "Loja",
      "Segmento",
      `Vendas ${days}d (R$)`,
      "Vendas (qtd)",
      "Vendas período anterior (R$)",
      "Aprovadas",
      "Recusadas",
      "Em aberto (R$)",
      "Vencido (R$)",
      "Inadimplência (%)",
    ],
    ...rows.map((row) => [
      row.name,
      normalizedSegment(row.segment),
      csvMoney(Number(row.sales_cents_now)),
      String(row.sales_now),
      csvMoney(Number(row.sales_cents_before)),
      String(row.approved),
      String(row.rejected),
      csvMoney(Number(row.open_cents)),
      csvMoney(Number(row.overdue_cents)),
      pctText(row.overdue),
    ]),
  ];
  const totalOpen = rows.reduce((sum, row) => sum + Number(row.open_cents), 0);
  const totalOverdue = rows.reduce((sum, row) => sum + Number(row.overdue_cents), 0);
  const totalSales = rows.reduce((sum, row) => sum + Number(row.sales_cents_now), 0);

  return (
    <AdminScreen>
      <AdminHeading
        eyebrow="Lojas · Desempenho"
        title="Saúde das lojas"
        description="Compare vendas, aprovação e atraso para encontrar lojas que precisam de atenção."
        actions={<AdminCsvButton filename={`saude-das-lojas-${days}d.csv`} label="Exportar CSV" rows={csvRows} />}
      />
      <AdminPanel
        title="Filtros"
        description="A inadimplência sinaliza atenção a partir de 10% ou quando sobe 5 pontos em relação ao período anterior."
      >
        <form className="a2-filter-form" method="get" action="/operador/saude-lojas">
          <label className="a2-field" htmlFor="store-health-period">
            <span>Período</span>
            <select id="store-health-period" name="periodo" defaultValue={String(days)}>
              <option value="30">30 dias</option>
              <option value="90">90 dias</option>
            </select>
          </label>
          <label className="a2-field" htmlFor="store-health-search">
            <span>Filtrar nesta lista</span>
            <input id="store-health-search" name="q" type="search" maxLength={100} defaultValue={search} placeholder="Nome da loja" />
          </label>
          <label className="a2-field" htmlFor="store-health-segment">
            <span>Segmento</span>
            <select id="store-health-segment" name="segmento" defaultValue={segmentFilter}>
              <option value="">Todos os segmentos</option>
              {segments.map((item) => (
                <option key={item.key} value={item.key}>
                  {normalizedSegment(item.key || null)}
                </option>
              ))}
            </select>
          </label>
          <button className="a2-button is-primary" type="submit">
            Aplicar filtros
          </button>
          {order && (
            <>
              <input type="hidden" name="ordem" value={order} />
              <input type="hidden" name="direcao" value={direction} />
            </>
          )}
        </form>
      </AdminPanel>
      <AdminMetrics>
        <AdminMetric label="Lojas no filtro" value={String(rows.length)} hint={`${alerts.length} precisam de atenção`} />
        <AdminMetric label={`Vendas · ${days} dias`} value={formatCents(totalSales)} hint="Nas lojas filtradas" />
        <AdminMetric label="Carteira em aberto" value={formatCents(totalOpen)} hint="Saldo atual das lojas filtradas" />
        <AdminMetric
          label="Em atraso"
          value={formatCents(totalOverdue)}
          hint={totalOpen ? `${pctText(totalOverdue / totalOpen)} da carteira em aberto` : "Sem carteira em aberto"}
        />
      </AdminMetrics>
      {error && <AdminAlert tone="danger">Não foi possível calcular a saúde das lojas.</AdminAlert>}

      <AdminPanel
        title="Lojas que precisam de atenção"
        description="A inadimplência é um sinal para conversar com a loja. Ela não bloqueia vendas nem altera decisões."
      >
        {alerts.length === 0 ? (
          <AdminEmpty title={rows.length ? "Nenhum alerta neste período" : "Nenhuma loja neste filtro"} />
        ) : (
          <AdminTable label="Lojas com inadimplência elevada">
            <thead>
              <tr>
                <th>Loja</th>
                <th>Inadimplência atual</th>
                <th>Período anterior</th>
                <th>Valor vencido</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              {alerts.map((row) => (
                <tr key={row.store_id}>
                  <td>
                    {row.name}
                    <small>{normalizedSegment(row.segment)}</small>
                  </td>
                  <td>
                    <strong>{pctText(row.overdue)}</strong>
                  </td>
                  <td>{row.before === null ? "Sem histórico" : pctText(row.before)}</td>
                  <td>{formatCents(Number(row.overdue_cents))}</td>
                  <td>
                    <Link className="a2-text-link" href={`/operador/lojas/${row.store_id}`}>
                      Abrir loja
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </AdminTable>
        )}
      </AdminPanel>

      <AdminPanel title="Todas as lojas" description={`${rows.length} resultado(s) · ${days} dias. Ordene pela métrica desejada.`}>
        {rows.length === 0 ? (
          <AdminEmpty
            title={
              error
                ? "A lista será exibida quando os dados carregarem"
                : search || segmentFilter
                  ? "Nenhuma loja corresponde aos filtros"
                  : "Nenhuma loja disponível para comparação"
            }
          />
        ) : (
          <AdminTable label="Indicadores de saúde por loja">
            <thead>
              <tr>
                <th>Loja</th>
                <th aria-sort={sortState("vendas")}>
                  <Link className="a2-text-link" href={sortHref("vendas")}>
                    Vendas
                  </Link>
                </th>
                <th>Tendência</th>
                <th aria-sort={sortState("aprovacao")}>
                  <Link className="a2-text-link" href={sortHref("aprovacao")}>
                    Aprovação
                  </Link>
                </th>
                <th aria-sort={sortState("aberto")}>
                  <Link className="a2-text-link" href={sortHref("aberto")}>
                    Em aberto
                  </Link>
                </th>
                <th aria-sort={sortState("inadimplencia")}>
                  <Link className="a2-text-link" href={sortHref("inadimplencia")}>
                    Inadimplência
                  </Link>
                </th>
                <th>Meta mensal</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const difference = Number(row.sales_cents_now) - Number(row.sales_cents_before);
                const goal = goals.get(row.store_id);
                const segment = segments.find((entry) => entry.key === (row.segment ?? ""));
                const overduePct =
                  row.overdue_before_ratio === null ? "Sem histórico" : `Antes ${pctText(Number(row.overdue_before_ratio))}`;
                const goalPct =
                  goal && Number(goal.target_cents) > 0 ? Math.round((Number(goal.sold_cents) / Number(goal.target_cents)) * 100) : null;
                return (
                  <tr key={row.store_id}>
                    <td>
                      <Link className="a2-text-link" href={`/operador/lojas/${row.store_id}`}>
                        {row.name}
                      </Link>
                      <small>{normalizedSegment(row.segment)}</small>
                    </td>
                    <td>
                      {formatCents(Number(row.sales_cents_now))}
                      <small>{row.sales_now} venda(s)</small>
                    </td>
                    <td>
                      {difference === 0 ? "Estável" : `${difference > 0 ? "+" : "−"}${formatCents(Math.abs(difference))}`}
                      <small>vs. período anterior</small>
                    </td>
                    <td>
                      {row.approval === null ? "—" : pctText(row.approval)}
                      <small>
                        {row.approved} aprovadas · {row.rejected} recusadas
                      </small>
                    </td>
                    <td>{formatCents(Number(row.open_cents))}</td>
                    <td>
                      <strong>{pctText(row.overdue)}</strong>
                      <small>
                        {overduePct}
                        {segment && segment.stores > 1 ? ` · segmento ${segment.open ? pctText(segment.overdue / segment.open) : "—"}` : ""}
                      </small>
                    </td>
                    <td>
                      {goalPct === null ? "Sem meta" : `${goalPct}%`}
                      <small>{goal ? `${formatCents(Number(goal.sold_cents))} de ${formatCents(Number(goal.target_cents))}` : ""}</small>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </AdminTable>
        )}
      </AdminPanel>

      <AdminPanel title="Comparativo por segmento" description={`Totais das lojas do mesmo segmento, no período de ${days} dias.`}>
        {segments.length === 0 ? (
          <AdminEmpty title="Sem dados de segmento" />
        ) : (
          <AdminTable label="Comparativo entre segmentos">
            <thead>
              <tr>
                <th>Segmento</th>
                <th>Lojas</th>
                <th>Vendas</th>
                <th>Média por loja</th>
                <th>Aprovação</th>
                <th>Inadimplência</th>
              </tr>
            </thead>
            <tbody>
              {segments.map((entry) => (
                <tr key={entry.key}>
                  <td>{normalizedSegment(entry.key || null)}</td>
                  <td>{entry.stores}</td>
                  <td>{formatCents(entry.sales)}</td>
                  <td>{formatCents(Math.round(entry.sales / entry.stores))}</td>
                  <td>{entry.approved + entry.rejected ? pctText(entry.approved / (entry.approved + entry.rejected)) : "—"}</td>
                  <td>{entry.open ? pctText(entry.overdue / entry.open) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </AdminTable>
        )}
      </AdminPanel>
    </AdminScreen>
  );
}
