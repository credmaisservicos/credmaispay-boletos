import Link from "next/link";
import { AdminAlert, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { loadReceiptComponents, loadStatementAiUsage, readReceiptFilters } from "@/lib/operator/receipt-components";
import { isPreviewMode } from "@/lib/preview/client";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { formatCents, formatMonth, todayInBrazil } from "@/lib/ui/labels";
import "./operator-receipts.css";

export default async function OperatorReceiptComponentsPage({ searchParams }: { searchParams: Promise<{ de?: string; ate?: string; loja?: string; segmento?: string }> }) {
  const { client } = await requireOperatorPermission("finance");
  const today = todayInBrazil();
  const filter = readReceiptFilters(await searchParams, today);
  const preview = await isPreviewMode();
  const [rows, stores, usage] = await Promise.all([
    preview ? null : loadReceiptComponents(client, filter), loadOperatorStoreOptions(client, "reports"), preview ? null : loadStatementAiUsage(client, filter),
  ]);
  const selectedStore = filter.store && !(stores.data ?? []).some((store) => store.id === filter.store) ? filter.store : null;
  const total = (key: "received_cents" | "contract_charges_cents" | "late_charges_cents" | "refunds_cents") => formatCents((rows ?? []).reduce((sum, row) => sum + row[key], 0));

  return <AdminScreen>
    <AdminHeading eyebrow="Relatórios · Financeiro" title="Composição dos recebimentos" description={`Valores registrados entre ${formatMonth(filter.from)} e ${formatMonth(filter.to)}.`} actions={<Link className="a2-button" href="/operador/relatorios">Relatórios financeiros</Link>} />
    <AdminPanel title="Período e lojas" description="O período usa a data da baixa. Você pode filtrar por loja ou segmento.">
      <form className="a2-receipt-filters" method="get">
        <label>De<input type="date" name="de" defaultValue={filter.from} max={today} required /></label><label>Até<input type="date" name="ate" defaultValue={filter.to} max={today} required /></label>
        <label>Loja<select name="loja" defaultValue={filter.store ?? ""}><option value="">Todas as lojas</option>{selectedStore && <option value={selectedStore}>Loja selecionada</option>}{(stores.data ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
        <label>Segmento<select name="segmento" defaultValue={filter.segment ?? ""}><option value="">Todos os segmentos</option>{Object.entries(STORE_SEGMENTS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <button className="a2-button is-primary" type="submit">Consultar</button>
      </form>
      {stores.error && <AdminAlert tone="warning">Não foi possível carregar as opções de loja.</AdminAlert>}
      {!filter.valid ? <AdminAlert tone="danger">Confira as datas e os filtros das lojas.</AdminAlert> : preview ? <AdminAlert tone="info">A composição aparece quando a consulta recebe registros reais da operação.</AdminAlert> : !rows && <AdminAlert tone="danger">Não foi possível confirmar a composição dos recebimentos.</AdminAlert>}
    </AdminPanel>
    {rows && <>
      <AdminMetrics><AdminMetric label="Recebimentos registrados" value={total("received_cents")} /><AdminMetric label="Acréscimo contratual" value={total("contract_charges_cents")} /><AdminMetric label="Multas e juros" value={total("late_charges_cents")} /><AdminMetric label="Estornos reconhecidos" value={total("refunds_cents")} /></AdminMetrics>
      <AdminPanel title="Recebimentos por mês da baixa" description="Acordos e pagamentos sem composição confirmada aparecem em “Sem composição”.">
        {rows.length === 0 ? <AdminEmpty title="Sem recebimentos no período" /> : <AdminTable label="Composição de recebimentos"><thead><tr><th>Mês</th><th>Recebido</th><th>Principal</th><th>Acréscimo contratual</th><th>Mora</th><th>Sem composição</th><th>Baixas sem valor</th><th>Estornos</th></tr></thead><tbody>{rows.map((row) => <tr key={row.month}><th scope="row">{formatMonth(row.month)}</th><td>{formatCents(row.received_cents)}</td><td>{formatCents(row.principal_cents)}</td><td>{formatCents(row.contract_charges_cents)}</td><td>{formatCents(row.late_charges_cents)}</td><td>{formatCents(row.unallocated_cents)}</td><td>{row.missing_amount_count}</td><td>{formatCents(row.refunds_cents)}</td></tr>)}</tbody></AdminTable>}
        <p className="a2-muted">O estorno entra no mês em que a reabertura foi confirmada na conciliação.</p>
      </AdminPanel>
      <AdminPanel title="Consultas de crédito por competência" description="Custos de bureau registrados para consultas concluídas em produção. A competência usa a data de conclusão.">
        <AdminTable label="Custos de bureau por mês"><thead><tr><th>Mês</th><th>Custo registrado</th></tr></thead><tbody>{rows.map((row) => <tr key={row.month}><th scope="row">{formatMonth(row.month)}</th><td>{formatCents(row.bureau_cost_cents)}</td></tr>)}</tbody></AdminTable>
      </AdminPanel>
    </>}
    {filter.valid && <AdminPanel title="Uso de IA na leitura de extratos" description="Conta extratos com uma tentativa finalizada e tokens registrados. A competência usa a data de conclusão em Brasília.">
      {preview ? <p className="a2-muted">Os indicadores de uso aparecem com registros reais da operação.</p> : !usage ? <AdminAlert tone="danger">Não foi possível carregar o uso registrado de IA.</AdminAlert> : <>
        {usage.length ? <AdminTable label="Uso de IA por mês"><thead><tr><th>Mês</th><th>Leituras registradas</th><th>Tokens de entrada</th><th>Tokens de saída</th></tr></thead><tbody>{usage.map((row) => <tr key={row.month}><th scope="row">{formatMonth(row.month)}</th><td>{row.statement_count}</td><td>{row.input_tokens}</td><td>{row.output_tokens}</td></tr>)}</tbody></AdminTable> : <AdminEmpty title="Sem uso registrado neste período" />}
        <p className="a2-muted">Novas tentativas, pareceres de crédito e pré-checagens de documentos não entram nesta medição. Zero leituras significa que não há medição no recorte.</p>
      </>}
      <p className="a2-muted">Custo indisponível: a tarifa de IA ainda não foi registrada.</p>
    </AdminPanel>}
  </AdminScreen>;
}
