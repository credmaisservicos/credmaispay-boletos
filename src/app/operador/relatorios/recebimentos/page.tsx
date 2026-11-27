import { DataTable } from "@/components/ui/data-table";
import Link from "next/link";
import { FinanceHeading, FinanceSummary } from "@/components/finance-workspace";
import { ErrorNote } from "@/components/ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { loadReceiptComponents, loadStatementAiUsage, readReceiptFilters } from "@/lib/operator/receipt-components";
import { isPreviewMode } from "@/lib/preview/client";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { formatCents, formatMonth, todayInBrazil } from "@/lib/ui/labels";

export default async function OperatorReceiptComponentsPage({ searchParams }: { searchParams: Promise<{ de?: string; ate?: string; loja?: string; segmento?: string }> }) {
  const { client } = await requireOperatorPermission("finance");
  const today = todayInBrazil();
  const filter = readReceiptFilters(await searchParams, today);
  const preview = await isPreviewMode();
  const [rows, stores, usage] = await Promise.all([
    preview ? null : loadReceiptComponents(client, filter),
    loadOperatorStoreOptions(client, "reports"),
    preview ? null : loadStatementAiUsage(client, filter),
  ]);
  const selectedStore = filter.store && !(stores.data ?? []).some(store => store.id === filter.store) ? filter.store : null;
  const total = (key: "received_cents" | "contract_charges_cents" | "late_charges_cents" | "refunds_cents") => formatCents((rows ?? []).reduce((sum, row) => sum + row[key], 0));
  return <div className="page-content ob-page">
    <FinanceHeading title="Composição dos recebimentos" backHref="/operador/financeiro">
      <Link className="ob-btn" href="/operador/relatorios">Relatórios financeiros</Link>
    </FinanceHeading>
    <section className="ob-card" aria-labelledby="receipt-filter-title">
      <div className="ob-head"><h2 id="receipt-filter-title">Período e lojas</h2></div>
      <form className="ob-list-tools" method="get">
        <label className="ob-list-field">De<input type="date" name="de" defaultValue={filter.from} max={today} required /></label>
        <label className="ob-list-field">Até<input type="date" name="ate" defaultValue={filter.to} max={today} required /></label>
        <label className="ob-list-field">Loja<select name="loja" defaultValue={filter.store ?? ""}>
          <option value="">Todas as lojas</option>{selectedStore && <option value={selectedStore}>Loja selecionada</option>}
          {(stores.data ?? []).map(store => <option key={store.id} value={store.id}>{store.name}</option>)}
        </select></label>
        <label className="ob-list-field">Segmento<select name="segmento" defaultValue={filter.segment ?? ""}>
          <option value="">Todos os segmentos</option>{Object.entries(STORE_SEGMENTS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <button className="ob-btn is-dark" type="submit">Consultar</button>
      </form>
      {stores.error && <ErrorNote retry>Não foi possível consultar as opções de loja.</ErrorNote>}
      {!filter.valid ? <ErrorNote>Confira as datas e os filtros das lojas.</ErrorNote>
        : preview ? <p className="ob-quiet">A composição fica disponível com os registros da operação.</p>
          : !rows && <ErrorNote retry>Não foi possível confirmar a composição dos recebimentos.</ErrorNote>}
    </section>
    {rows && <>
      <FinanceSummary label="Movimentos registrados no período" metrics={[
        { label: "Recebimentos registrados", value: total("received_cents") },
        { label: "Acréscimo do contrato", value: total("contract_charges_cents") },
        { label: "Multas e juros de atraso", value: total("late_charges_cents") },
        { label: "Estornos reconhecidos", value: total("refunds_cents") },
      ]} />
      <section className="ob-card" aria-labelledby="receipt-details-title">
        <div className="ob-head"><div><h2 id="receipt-details-title">Recebimentos por data da baixa</h2>
          <p>Acordos e pagamentos com valor diferente do contrato aparecem em Sem composição quando o principal e o acréscimo não podem ser confirmados.</p></div></div>
        <div className="overflow-x-auto"><table className="data-table min-w-[900px]">
          <thead><tr><th>Mês</th><th>Recebido</th><th>Principal</th><th>Acréscimo contratual</th><th>Mora</th><th>Sem composição</th><th>Baixas sem valor</th><th>Estornos</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.month}><th scope="row">{formatMonth(row.month)}</th><td>{formatCents(row.received_cents)}</td>
            <td>{formatCents(row.principal_cents)}</td><td>{formatCents(row.contract_charges_cents)}</td><td>{formatCents(row.late_charges_cents)}</td>
            <td>{formatCents(row.unallocated_cents)}</td><td>{row.missing_amount_count}</td><td>{formatCents(row.refunds_cents)}</td></tr>)}</tbody>
        </table></div>
        <p className="ob-quiet">O mês do estorno segue o registro da reabertura confirmada na conciliação.</p>
      </section>
      <section className="ob-card" aria-labelledby="receipt-costs-title">
        <div className="ob-head"><div><h2 id="receipt-costs-title">Consultas de crédito por competência</h2>
          <p>Custo de bureau registrado nas consultas concluídas em produção. A competência usa a data de conclusão da consulta.</p></div></div>
        <DataTable caption="Consultas de crédito por competência" className="data-table"><thead><tr><th>Mês</th><th>Custo registrado</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.month}><th scope="row">{formatMonth(row.month)}</th><td>{formatCents(row.bureau_cost_cents)}</td></tr>)}</tbody></DataTable>
      </section>
    </>}
    {filter.valid && <section className="ob-card" aria-labelledby="statement-ai-usage-title">
      <div className="ob-head"><div><h2 id="statement-ai-usage-title">Uso de IA na leitura de extratos</h2>
        <p>Inclui extratos com uma única tentativa finalizada e tokens registrados no banco. A data de conclusão em Brasília determina o mês. Extratos com novas tentativas, pareceres de crédito e pré-checagens de documentos ficam fora da medição.</p></div></div>
      {preview ? <p className="ob-quiet">Os indicadores de uso ficam disponíveis com os registros da operação.</p>
        : !usage ? <ErrorNote retry>Não foi possível carregar o uso registrado de IA.</ErrorNote>
          : <><DataTable caption="Uso registrado por mês" className="data-table"><thead><tr><th>Mês</th><th>Leituras com uso registrado</th><th>Tokens de entrada</th><th>Tokens de saída</th></tr></thead>
            <tbody>{usage.map(row => <tr key={row.month}><th scope="row">{formatMonth(row.month)}</th><td>{row.statement_count}</td>
              <td>{row.input_tokens}</td><td>{row.output_tokens}</td></tr>)}</tbody></DataTable>
            <p className="ob-quiet">Zero leituras indica que não há medição registrada no recorte.</p></>}
      <p className="ob-quiet">Custo indisponível. A tarifa de IA ainda não está registrada.</p>
    </section>}
  </div>;
}
