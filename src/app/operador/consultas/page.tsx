import { DonutChart } from "@/components/charts";
import { MonthBars } from "@/components/month-bars";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { adjustStoreCredit, refreshBureauCatalog } from "@/app/actions/bureau";
import { BUREAU_STATUS, maskDocument } from "@/lib/bureau/items";
import { BureauConsultForm } from "@/components/bureau/consult-form";
import { FilterChips } from "@/components/ui";
import { loadBureauCatalog } from "@/lib/bureau/run";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

const one = <T,>(value: T | T[] | null) => Array.isArray(value) ? value[0] ?? null : value;
// Errors of the owner's own consultation (the others on this page are about the balance adjustment).
const CONSULT_ERRORS: Record<string, string> = {
  indisponivel: "Consulta indisponível: a chave do birô não está configurada.", consentimento_obrigatorio: "Marque a confirmação de finalidade legítima (LGPD).",
  finalidade_obrigatoria: "Escolha a finalidade da consulta.", documento_invalido: "CPF ou CNPJ inválido. Confira os números.", itens_invalidos: "Escolha itens válidos para este documento.",
  cep_obrigatorio: "Um dos itens escolhidos precisa do CEP do consultado.", cep_invalido: "CEP inválido.", falha: "Não foi possível iniciar a consulta.",
};
const CATALOG: Record<string, string> = { updated: "Preços atualizados pelo catálogo do provedor.", fresh: "Preços já estavam atualizados.", not_configured: "Chave do provedor não configurada.", failed: "Não foi possível ler o catálogo agora." };

/** All consultations (store-paid and CredMaisPay-paid) with provider cost vs charged; admin adjusts store balances. */
export default async function OperatorBureauPage({ searchParams }: { searchParams: Promise<{ mes?: string; loja?: string; origem?: string; erro?: string; ajuste?: string; catalogo?: string; documento?: string }> }) {
  const { client, membership } = await requireOperator();
  const isAdmin = operatorCan(membership.operator_role ?? "admin", "admin");
  const canConsult = operatorCan(membership.operator_role ?? "admin", "credit");
  const params = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(params.mes ?? "") ? params.mes! : new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()).slice(0, 7);
  const storeFilter = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.loja ?? "") ? params.loja! : "";
  const origin = params.origem === "store" || params.origem === "operator" ? params.origem : "";
  const [year, monthNumber] = month.split("-").map(Number);
  const from = new Date(Date.UTC(year, monthNumber - 1, 1, 3)).toISOString();
  const to = new Date(Date.UTC(year, monthNumber, 1, 3)).toISOString();
  // Totals come from the database (the list below is capped at 1000 rows; the sums must not be).
  const [{ data: rows }, { data: balances }, { data: stores }, { data: items }, { data: totals }, catalog] = await Promise.all([
    client.from("bureau_consultations").select("id, source, store_id, document, document_type, items, status, provider_cost_cents, charged_cents, refunded_cents, created_at, application_id, stores(name)")
      .gte("created_at", from).lt("created_at", to).order("created_at", { ascending: false }).limit(1000).match({ ...(storeFilter ? { store_id: storeFilter } : {}), ...(origin ? { source: origin } : {}) }),
    client.from("store_credit_balances").select("store_id, balance_cents, stores(name)").order("balance_cents", { ascending: false }).limit(200),
    client.from("stores").select("id, name").order("name").limit(1000),
    client.from("bureau_items").select("updated_at").order("updated_at", { ascending: false }).limit(1),
    client.rpc("bureau_period_summary", { p_from: from, p_to: to }).maybeSingle<{ charged_cents: number; store_cost_cents: number; operator_cost_cents: number }>(),
    canConsult ? loadBureauCatalog(client) : Promise.resolve(null),
  ]);
  const initialDocument = (params.documento ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 14);
  const list = rows ?? [];
  const charged = Number(totals?.charged_cents ?? 0), storeCost = Number(totals?.store_cost_cents ?? 0), operatorCost = Number(totals?.operator_cost_cents ?? 0);

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Análise de crédito</p><h1>Consultas de crédito</h1><p>Consultas das lojas (pagas pelo saldo) e da análise (pagas pela CredMaisPay).{items?.[0] ? ` Preços atualizados em ${formatDateTime(items[0].updated_at)}.` : ""}</p></div>
      {isAdmin && <form action={refreshBureauCatalog}><button className="button-secondary" type="submit"><RefreshCw size={14} /> Atualizar preços</button></form>}</div>
    {params.catalogo && <div className="info-banner" role="status">{CATALOG[params.catalogo] ?? CATALOG.failed}</div>}
    {params.ajuste && <div className="info-banner" role="status">Ajuste de saldo registrado.</div>}
    {canConsult && catalog && <section className="detail-card mb-3" id="consultar">
      <div className="form-panel-heading"><div><h2>Consultar CPF ou CNPJ</h2><p>Consulta avulsa da CredMaisPay, paga por ela. Fica registrada com a finalidade escolhida.</p></div></div>
      {params.erro && CONSULT_ERRORS[params.erro] && <div className="form-error mb-3" role="alert">{CONSULT_ERRORS[params.erro]}</div>}
      {!catalog.configured ? <p className="status-explainer">A chave do birô não está configurada.</p>
        : catalog.items.length === 0 ? <p className="empty-state">Nenhum item de consulta disponível no catálogo.</p>
        : <BureauConsultForm operator items={catalog.items.map((item) => ({ ...item, store_cents: item.price_cents }))} balanceCents={0} initialDocument={initialDocument} bundles={catalog.bundles} preview={catalog.preview} />}
    </section>}
    {params.erro && !CONSULT_ERRORS[params.erro] && <div className="form-error mb-4" role="alert">{params.erro === "ajuste-saldo" ? "O ajuste deixaria o saldo negativo." : "Confira a loja, o valor (ex.: 50,00 ou -50,00) e o motivo (3 a 300 caracteres)."}</div>}
    <form className="search-form mb-3"><label htmlFor="mes" className="text-[12px]">Mês</label><input id="mes" name="mes" type="month" defaultValue={month} />
      <label htmlFor="consult-store" className="screen-reader-only">Loja</label><select id="consult-store" name="loja" defaultValue={storeFilter}><option value="">Todas as lojas</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
      {origin && <input type="hidden" name="origem" value={origin} />}<button className="button-secondary" type="submit">Ver</button></form>
    <FilterChips active={origin || "todas"} items={[["todas", "Todas as origens", ""], ["store", "Lojas", "store"], ["operator", "Análise", "operator"]].map(([key, label, value]) => ({ key, label, href: `/operador/consultas?${new URLSearchParams({ mes: month, ...(storeFilter ? { loja: storeFilter } : {}), ...(value ? { origem: value } : {}) })}` }))} />
    <div className="grid gap-3 sm:grid-cols-4 mb-3">
      <article className="metric-card"><div className="metric-label"><span>Cobrado das lojas</span></div><strong className="metric-value">{formatCents(charged)}</strong></article>
      <article className="metric-card"><div className="metric-label"><span>Custo das lojas no provedor</span></div><strong className="metric-value">{formatCents(storeCost)}</strong></article>
      <article className="metric-card metric-accent"><div className="metric-label"><span>Receita (margem)</span></div><strong className="metric-value">{formatCents(charged - storeCost)}</strong></article>
      <article className="metric-card"><div className="metric-label"><span>Custo da análise (CredMaisPay)</span></div><strong className="metric-value">{formatCents(operatorCost)}</strong></article>
    </div>
    <div className="overview-grid">
      <section className="panel"><DonutChart title="Consultas por origem" caption={month} center={String(list.length)} centerLabel="consultas" slices={[
        { label: "Lojas", value: list.filter((row) => row.source === "store").length, display: String(list.filter((row) => row.source === "store").length), color: "var(--chart-1)" },
        { label: "Análise de fichas", value: list.filter((row) => row.source === "operator" && row.application_id).length, display: String(list.filter((row) => row.source === "operator" && row.application_id).length), color: "var(--chart-2)" },
        { label: "Consultas avulsas", value: list.filter((row) => row.source === "operator" && !row.application_id).length, display: String(list.filter((row) => row.source === "operator" && !row.application_id).length), color: "var(--chart-3)" },
      ]} /></section>
      <section className="panel"><MonthBars title="Consultas por dia" caption={month} currentKey={null} points={Array.from({ length: new Date(Date.UTC(year, monthNumber, 0)).getUTCDate() }, (_, index) => {
        const key = `${month}-${String(index + 1).padStart(2, "0")}`;
        const value = list.filter((row) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(row.created_at)) === key).length;
        return { key, label: String(index + 1), value, display: `${value} consulta(s)` };
      })} /></section>
    </div>
    <section className="panel mb-3"><div className="panel-header"><div><h2>Consultas do mês</h2><p>{list.length} consulta(s){storeFilter || origin ? " neste filtro; os totais acima são do mês inteiro" : ""}</p></div></div>
      {list.length === 0 ? <p className="empty-state">Nenhuma consulta neste mês.</p> : <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[720px]">
        <thead><tr><th>Data</th><th>Origem</th><th>Documento</th><th>Itens</th><th>Custo</th><th>Cobrado</th><th>Situação</th></tr></thead>
        <tbody>{list.map((row) => {
          const [label, tone] = BUREAU_STATUS[row.status] ?? [row.status, "status-review"];
          return <tr key={row.id}>
            <td>{formatDateTime(row.created_at)}</td>
            <td>{row.source === "store" ? (row.store_id ? <Link className="table-link" href={`/operador/lojas/${row.store_id}`}>{one(row.stores as { name: string } | { name: string }[] | null)?.name ?? "Loja"}</Link> : one(row.stores as { name: string } | { name: string }[] | null)?.name ?? "Loja") : row.application_id ? <Link className="table-link" href={`/operador/solicitacoes/${row.application_id}#bureau`}>Análise</Link> : <Link className="table-link" href={`/operador/consultas/${row.id}`}>Avulsa</Link>}</td>
            <td>{row.document_type.toUpperCase()} {maskDocument(row.document)}</td>
            <td className="text-muted">{row.items.join(", ")}</td>
            <td>{row.provider_cost_cents == null || !Number.isFinite(Number(row.provider_cost_cents)) ? "—" : formatCents(Number(row.provider_cost_cents))}</td>
            <td className="font-bold">{row.source === "store" ? formatCents(Number(row.charged_cents) - Number(row.refunded_cents)) : "—"}</td>
            <td><span className={`status-pill ${tone}`}>{label}</span></td>
          </tr>;
        })}</tbody>
      </table></div>}
    </section>
    <section className="panel"><div className="panel-header"><div><h2>Saldos das lojas</h2><p>Recargas por Pix menos consultas</p></div></div>
      {(balances ?? []).length === 0 ? <p className="empty-state">Nenhuma loja com saldo ainda.</p> : <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[400px]">
        <thead><tr><th>Loja</th><th>Saldo</th></tr></thead>
        <tbody>{balances!.map((row) => <tr key={row.store_id}><td>{one(row.stores as { name: string } | { name: string }[] | null)?.name ?? (stores ?? []).find((store) => store.id === row.store_id)?.name ?? "Loja"}</td><td className="font-bold">{formatCents(Number(row.balance_cents))}</td></tr>)}</tbody>
      </table></div>}
      {isAdmin && <form action={adjustStoreCredit} className="boleto-form px-3 pb-3">
        <h3>Ajuste manual de saldo</h3>
        <div className="form-grid">
          <div className="form-field"><label htmlFor="adj-store">Loja</label><select id="adj-store" name="store_id" required defaultValue=""><option value="" disabled>Escolha a loja</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></div>
          <div className="form-field"><label htmlFor="adj-amount">Valor (R$; negativo para tirar)</label><input id="adj-amount" name="amount" required placeholder="50,00 ou -50,00" /></div>
          <div className="form-field form-field-wide"><label htmlFor="adj-reason">Motivo</label><input id="adj-reason" name="reason" required minLength={3} maxLength={300} /></div>
        </div>
        <button className="button-primary" type="submit">Registrar ajuste</button>
      </form>}
    </section>
  </div>;
}
