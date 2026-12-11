import Link from "next/link";
import { storeCan } from "@/lib/store/permissions";
import { Download, MessageCircle, Phone } from "lucide-react";
import "./cobrancas.css";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { loadStoreOverdue, readStoreOverdueFilters, STORE_OVERDUE_PAGE_SIZE } from "@/lib/queries/store-overdue";
import { requireStoreCan } from "@/lib/store/context";
import { storeContactPhone, storeListPage } from "@/lib/store/list-filters";
import { hideCpf, hidePhone } from "@/lib/ui/masks";
import { FinanceHeading } from "@/components/finance-workspace";
import { formatCents, formatDay } from "@/lib/ui/labels";

/** Attention list: customers with an overdue installment. The store only guides them; CredMaisPay does the billing. */
export default async function StoreLateCustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, storeName, membership } = await requireStoreCan("financeiro_ler");
  const params = await searchParams;
  const filters = readStoreOverdueFilters(params);
  const requested = storeListPage(typeof params.pagina === "string" ? params.pagina : undefined);
  const { data, error } = await loadStoreOverdue(client, filters, requested);
  const rows = data?.rows ?? [];
  const page = data?.page ?? 1;
  const canExport = storeCan(membership, "financeiro_exportar");
  const pageHref = (n: number) => `/loja/cobrancas?${new URLSearchParams([...filters.query, ["pagina", String(n)]])}`;
  const exportHref = `/loja/cobrancas/exportar${filters.query.size ? `?${filters.query}` : ""}`;
  return <div className="chronicle-page finance-module chronicle-queue store-list-page cb-page">
    <FinanceHeading chronicle title="Clientes em atraso" backHref="/loja/financeiro">
      <div className="chronicle-header-actions"><Link className="chronicle-button" href="/loja/clientes?filtro=atraso">Buscar em Clientes</Link>
        {canExport && data && <Link className="chronicle-button" href={exportHref} prefetch={false}><Download size={16} aria-hidden />Exportar CSV</Link>}
      </div>
    </FinanceHeading>
    <section className="queue-workspace" aria-labelledby="store-overdue-title">
      <div className="chronicle-widget-header"><h2 id="store-overdue-title" className="screen-reader-only">Clientes com parcelas vencidas</h2></div>
      <p className="ob-quiet">A CredMaisPay faz a cobrança. Oriente o cliente a pagar ou pedir um acordo pelo app.</p>
      <ListToolbar action="/loja/cobrancas" label="Filtrar clientes em atraso" sealedSearch
        search={{ name: "q", value: filters.term, maxLength: 100, placeholder: "Nome ou CPF" }}
        filterCount={[filters.days, filters.amount].filter(Boolean).length}
        filters={<>
          <label>Atraso mínimo em dias<input name="dias" type="number" min={1} max={99999} defaultValue={filters.days} /></label>
          <label>Valor em atraso a partir de R$<input name="valor" type="text" inputMode="decimal" placeholder="0,00" maxLength={16} defaultValue={filters.amount} /></label>
        </>}
        active={[...filters.query].map(([key, value]) => ({
          label: key === "dias" ? `Atraso de ${value} dias ou mais` : key === "valor" ? `A partir de R$ ${value}` : key === "q" ? `Busca: ${value}` : "Busca por documento",
          removeHref: `/loja/cobrancas?${new URLSearchParams([...filters.query].filter(([name]) => name !== key))}`,
        }))}
        clearHref={filters.query.size > 0 || !filters.valid ? "/loja/cobrancas" : undefined} />
      {!filters.valid ? <p className="form-error" role="alert">Confira os dias, o valor mínimo ou refaça a busca do cliente.</p>
        : error && <ErrorNote retry>Não foi possível carregar os clientes em atraso.</ErrorNote>}
      {data && rows.length === 0 && <div className="queue-empty"><p>Nenhum cliente com parcelas vencidas para estes filtros.</p></div>}
      {rows.length > 0 && <div className="queue-records overflow-x-auto" role="region" tabIndex={0} aria-label="Tabela de clientes em atraso">
        <table className="queue-table data-table store-cards" role="table" aria-label="Parcelas vencidas por cliente">
          <thead className="store-card-table-head" role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Cliente</th><th role="columnheader" scope="col">Saldo em atraso</th><th role="columnheader" scope="col">Vencimento mais antigo</th><th role="columnheader" scope="col"><span className="screen-reader-only">Contato</span></th></tr></thead>
          <tbody role="rowgroup">{rows.map((customer) => {
            const phone = storeContactPhone(customer.phone ?? ""), first = customer.full_name.split(" ")[0];
            const wa = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(`Olá, ${first}! Aqui é da ${storeName}. Notamos uma parcela em aberto no seu crediário. Você pode pagar pelo app do cliente CredMaisPay ou pedir um acordo por lá. Qualquer dúvida, estamos aqui.`)}` : null;
            return <tr key={customer.id} role="row">
              <td role="cell"><Link href={`/loja/clientes/${customer.id}?origem=atraso&pagina=${page}`} className="row-title">{customer.full_name}</Link><small>CPF {hideCpf(customer.cpf ?? "")} · {hidePhone(customer.phone ?? "")}{customer.neighborhood ? ` · ${customer.neighborhood}` : ""}</small></td>
              <td role="cell" data-label="Saldo em atraso"><strong>{formatCents(customer.overdue_cents)}</strong><small>{customer.overdue_count} {customer.overdue_count === 1 ? "parcela vencida" : "parcelas vencidas"}</small></td>
              <td role="cell" data-label="Vencimento mais antigo"><strong>{formatDay(customer.oldest_due_on)}</strong><small>{customer.overdue_days} {customer.overdue_days === 1 ? "dia" : "dias"} em atraso</small></td>
              <td role="cell"><div className="cb-actions">
                {wa ? <a className="chronicle-button" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden /> Orientar no WhatsApp</a> : <small>Confira o telefone no cadastro.</small>}
                {phone && <a className="icon-action" href={`tel:+${phone}`} aria-label={`Ligar para ${customer.full_name}`} title="Ligar"><Phone size={17} aria-hidden /></a>}
              </div></td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
      {data && <ListPagination page={page} count={data.count} pageSize={STORE_OVERDUE_PAGE_SIZE} href={pageHref} label="Páginas de clientes em atraso" />}
    </section>
    <details className="chronicle-widget ob-fold">
      <summary className="disclosure-button">Como orientar o cliente</summary>
      <div className="ob-fold-content">
        <p className="ob-quiet">A mensagem pronta lembra o cliente da parcela em aberto. No app, ele pode pagar por Pix ou boleto e consultar as opções de acordo.</p>
        <div className="inline-actions"><Link className="ob-chip" href="/loja/tutorial/cobrancas-da-carteira">Guia de cobranças da carteira</Link><Link className="ob-chip" href="/loja/relatorios#carteira">Ver saúde da carteira</Link></div>
      </div>
    </details>
  </div>;
}
