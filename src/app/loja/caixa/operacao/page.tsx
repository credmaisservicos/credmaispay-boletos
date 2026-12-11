import { ModalAction } from "@/components/modal-action";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Download } from "lucide-react";
import { FinanceHeading, FinanceSummary } from "@/components/finance-workspace";
import { ListPagination } from "@/components/list-pagination";
import { ErrorNote } from "@/components/ui";
import { isPreviewMode } from "@/lib/preview/client";
import { CASH_MOVEMENT_LABELS, CASH_REGISTER_PAGE_SIZE, loadCashRegister, readCashRegisterPeriod } from "@/lib/store/cash-register";
import { requireStoreCan } from "@/lib/store/context";
import { storeListPage } from "@/lib/store/list-filters";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { CashMovementForm } from "./movement-form";
import "@/components/store/store-extras.css";

const path = "/loja/caixa/operacao";

export default async function StoreCashRegisterPage({ searchParams }: { searchParams: Promise<{ de?: string; ate?: string; pagina?: string; registrado?: string }> }) {
  const { client, storeName, storeId, membership } = await requireStoreCan("caixa_ler");
  const params = await searchParams;
  const today = todayInBrazil();
  const period = readCashRegisterPeriod(params, today);
  const { data, error } = await loadCashRegister(client, period, storeListPage(params.pagina));
  const active = data?.active;
  const canRecord = storeCan(membership, "caixa_lancar") && !await isPreviewMode();
  const canExport = Boolean(data) && storeCan(membership, "financeiro_exportar");
  const dateParams = { de: period.from, ate: period.to };
  const exportHref = `/loja/caixa/exportar?${new URLSearchParams({ ...dateParams, unidade: storeId, movimentos: "1" })}`;
  return <div className="chronicle-page finance-module store-list-page">
    <FinanceHeading chronicle title="Caixa em dinheiro" description={storeName} backHref="/loja/financeiro">
      <Link className="button-secondary" href="/loja/caixa">Movimento do dia</Link>
    </FinanceHeading>
    <section id="caixa-atual" className="chronicle-widget" aria-labelledby="cash-register-heading">
      <div className="chronicle-widget-header"><div><h2 id="cash-register-heading">Caixa atual</h2>
        {active && <p>Aberto em {formatDateTime(active.opened_at)}</p>}</div></div>
      {params.registrado === "1" && <p className="info-banner" role="status">Lançamento registrado.</p>}
      {!period.valid && <p className="ob-quiet">Corrija o período para consultar o caixa.</p>}
      {period.valid && error && <ErrorNote retry>Não foi possível carregar o caixa.</ErrorNote>}
      {data && !active && <>
        <p className="ob-quiet">Nenhum caixa aberto. {canRecord && "Abra o caixa antes de registrar as vendas em dinheiro do turno."}</p>
        {canRecord && <CashMovementForm mode="open" storeId={storeId} requestKey={randomUUID()} />}
      </>}
      {active && <>
        <FinanceSummary label="Saldo em dinheiro" metrics={[
          { label: "Dinheiro inicial", value: formatCents(active.opening_cents) },
          { label: "Vendas em dinheiro", value: formatCents(active.sales_cents) },
          { label: "Saldo esperado", value: formatCents(active.expected_cents) },
        ]} />
        {canRecord && <div className="chronicle-header-actions" key={active.revision}>
          <ModalAction label="Registrar saída, sangria ou suprimento" triggerClassName="chronicle-button">
            <CashMovementForm mode="movement" storeId={storeId} sessionId={active.id} requestKey={randomUUID()} />
          </ModalAction>
          <ModalAction label="Conferir e fechar" triggerClassName="chronicle-button">
            <CashMovementForm mode="close" storeId={storeId} sessionId={active.id} revision={active.revision} requestKey={randomUUID()} />
          </ModalAction>
        </div>}
      </>}
    </section>
    <section id="movimentos" className="chronicle-widget" aria-labelledby="cash-movements-heading">
      <div className="chronicle-widget-header"><h2 id="cash-movements-heading">Histórico do caixa</h2>
        {canExport && <a className="button-secondary" href={exportHref}><Download size={16} aria-hidden />Exportar CSV</a>}
      </div>
      <form className="store-filter-grid" method="get" action={`${path}#movimentos`}>
        <label className="store-filter-field">Data inicial<input type="date" name="de" defaultValue={period.from} max={period.to || today} required /></label>
        <label className="store-filter-field">Data final<input type="date" name="ate" defaultValue={period.to} min={period.from || undefined} max={today} required /></label>
        <div className="inline-actions"><button className="button-secondary" type="submit">Consultar período</button></div>
      </form>
      {!period.valid && <ErrorNote>Confira a data inicial e a data final do período.</ErrorNote>}
      {data && data.rows.length === 0 && <p className="ob-ghost">Nenhum lançamento no período.</p>}
      {data && data.rows.length > 0 && <div className="overflow-x-auto"><table className="data-table store-cards">
        <thead><tr><th>Data e hora</th><th>Movimento</th><th>Valor</th><th>Saldo esperado</th><th>Diferença</th><th>Motivo</th></tr></thead>
        <tbody>{data.rows.map(row => <tr key={row.id}>
          <td data-label="Data e hora">{formatDateTime(row.happened_at)}</td><td data-label="Movimento">{CASH_MOVEMENT_LABELS[row.kind]}</td>
          <td data-label="Valor">{formatCents(row.amount_cents)}</td><td data-label="Saldo esperado">{row.expected_cents === null ? "—" : formatCents(row.expected_cents)}</td>
          <td data-label="Diferença">{row.difference_cents === null ? "—" : formatCents(row.difference_cents)}</td><td data-label="Motivo">{row.reason ?? "—"}</td>
        </tr>)}</tbody>
      </table></div>}
      {data && <ListPagination page={data.page} count={data.count} pageSize={CASH_REGISTER_PAGE_SIZE} href={page => `${path}?${new URLSearchParams({ ...dateParams, pagina: String(page) })}#movimentos`} label="Páginas de movimentos do caixa" />}
    </section>
  </div>;
}
