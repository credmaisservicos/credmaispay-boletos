import { ModalAction } from "@/components/modal-action";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { adjustStoreCredit, refreshBureauCatalog } from "@/app/actions/bureau";
import { BUREAU_STATUS, maskDocument } from "@/lib/bureau/items";
import { BureauConsultForm } from "@/components/bureau/consult-form";
import { CountUp } from "@/components/operator/count-up";
import { CsvButton } from "@/components/operator/csv-button";
import { loadBureauCatalog } from "@/lib/bureau/run";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import "./consultas.css";

const one = <T,>(value: T | T[] | null) => Array.isArray(value) ? value[0] ?? null : value;
// Errors of the owner's own consultation (the others on this page are about the balance adjustment).
const CONSULT_ERRORS: Record<string, string> = {
  indisponivel: "Consulta indisponível: a chave do birô não está configurada.", consentimento_obrigatorio: "Marque a confirmação de finalidade legítima (LGPD).",
  finalidade_obrigatoria: "Escolha a finalidade da consulta.", documento_invalido: "CPF ou CNPJ inválido. Confira os números.", itens_invalidos: "Escolha itens válidos para este documento.",
  cep_obrigatorio: "Um dos itens escolhidos precisa do CEP do consultado.", cep_invalido: "CEP inválido.", falha: "Não foi possível iniciar a consulta.",
};
const CATALOG: Record<string, string> = { updated: "Preços atualizados pelo catálogo do provedor.", fresh: "Preços já estavam atualizados.", not_configured: "Chave do provedor não configurada.", failed: "Não foi possível ler o catálogo agora." };
const LEDGER_KIND: Record<string, string> = { topup: "Recarga", consulta: "Consulta", estorno: "Estorno", ajuste: "Ajuste" };
// Visual cue only: a balance under the store limit is shown in dark red. It blocks nothing. A store without a balance row uses the column default.
const DEFAULT_LOW_BALANCE_CENTS = 3000;
const WALLET_LIMIT = 24;
const clock = () => Date.now();
const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));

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
  const initialDocument = (params.documento ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 14);
  const checkable = canConsult && (initialDocument.length === 11 || initialDocument.length === 14);
  // Totals come from the database (the list below is capped at 1000 rows; the sums must not be).
  const [{ data: rows }, { data: balances }, { data: stores }, { data: items }, { data: totals }, catalog, { data: sales }, { data: ledger }, { data: recent }] = await Promise.all([
    client.from("bureau_consultations").select("id, source, store_id, document, document_type, items, status, provider_cost_cents, charged_cents, refunded_cents, created_at, application_id, stores(name)")
      .gte("created_at", from).lt("created_at", to).order("created_at", { ascending: false }).limit(1000).match({ ...(storeFilter ? { store_id: storeFilter } : {}), ...(origin ? { source: origin } : {}) }),
    client.from("store_credit_balances").select("store_id, balance_cents, low_balance_cents, stores(name)").order("balance_cents", { ascending: false }).limit(200),
    client.from("stores").select("id, name").order("name").limit(1000),
    client.from("bureau_items").select("updated_at").order("updated_at", { ascending: false }).limit(1),
    client.rpc("bureau_period_summary", { p_from: from, p_to: to }).maybeSingle<{ charged_cents: number; store_cost_cents: number; operator_cost_cents: number }>(),
    canConsult ? loadBureauCatalog(client) : Promise.resolve(null),
    client.from("sales").select("store_id").neq("status", "cancelled").gte("created_at", from).lt("created_at", to).limit(5000),
    client.from("store_credit_ledger").select("store_id, kind, amount_cents, balance_after_cents, reason, created_at").order("created_at", { ascending: false }).limit(400),
    // A consultation of the same document in the last 30 days can be opened again at no cost.
    checkable ? client.from("bureau_consultations").select("id, created_at").eq("document", initialDocument).eq("status", "concluido").gte("created_at", new Date(clock() - 30 * 86_400_000).toISOString()).order("created_at", { ascending: false }).limit(1) : Promise.resolve({ data: null }),
  ]);
  const list = rows ?? [];
  const charged = Number(totals?.charged_cents ?? 0), storeCost = Number(totals?.store_cost_cents ?? 0), operatorCost = Number(totals?.operator_cost_cents ?? 0);
  const storeNames = new Map((stores ?? []).map((store) => [store.id, store.name]));
  const reusable = recent?.[0] ?? null;
  const reusableDays = reusable ? Math.max(0, Math.floor((clock() - Date.parse(reusable.created_at)) / 86_400_000)) : 0;

  // Line of consultations per day, drawn as SVG.
  const dayCount = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const perDay = new Map<string, number>();
  for (const row of list) perDay.set(dayOf(row.created_at), (perDay.get(dayOf(row.created_at)) ?? 0) + 1);
  const series = Array.from({ length: dayCount }, (_, index) => perDay.get(`${month}-${String(index + 1).padStart(2, "0")}`) ?? 0);
  const top = Math.max(1, ...series);
  const points = series.map((value, index) => `${Math.round(index / Math.max(1, dayCount - 1) * 600)},${Math.round(146 - value / top * 130)}`).join(" ");

  // Cost x sales per store (provider cost of the loaded consultations; sales created in the month).
  const perStore = new Map<string, { name: string; consults: number; cost: number; sales: number }>();
  const slot = (id: string, name: string) => { const current = perStore.get(id) ?? { name, consults: 0, cost: 0, sales: 0 }; perStore.set(id, current); return current; };
  for (const row of list) if (row.source === "store" && row.store_id) { const entry = slot(row.store_id, one(row.stores as { name: string } | { name: string }[] | null)?.name ?? storeNames.get(row.store_id) ?? "Loja"); entry.consults += 1; entry.cost += Number(row.provider_cost_cents ?? 0); }
  for (const sale of sales ?? []) if (perStore.has(sale.store_id)) perStore.get(sale.store_id)!.sales += 1;
  const costRows = [...perStore.entries()].sort((a, b) => b[1].cost - a[1].cost).slice(0, 12);

  // Wallets: stores with a balance row first, then the rest by name.
  const balanceOf = new Map((balances ?? []).map((row) => [row.store_id, Number(row.balance_cents)]));
  const walletStores = [...(stores ?? [])].sort((a, b) => Number(balanceOf.has(b.id)) - Number(balanceOf.has(a.id)) || (balanceOf.get(b.id) ?? 0) - (balanceOf.get(a.id) ?? 0)).slice(0, WALLET_LIMIT);
  const limitOf = new Map((balances ?? []).map((row) => [row.store_id, Number(row.low_balance_cents)]));
  const lowLimit = (id: string) => limitOf.get(id) ?? DEFAULT_LOW_BALANCE_CENTS;
  const consultsOf = (id: string) => perStore.get(id)?.consults ?? 0;
  const statementOf = (id: string) => (ledger ?? []).filter((row) => row.store_id === id).slice(0, 10);
  const lowCount = [...balanceOf].filter(([id, value]) => value < lowLimit(id)).length;
  const monthQuery = (extra: Record<string, string>) => `/operador/consultas?${new URLSearchParams({ mes: month, ...(storeFilter ? { loja: storeFilter } : {}), ...extra })}`;

  return <div className="page-content ob-page cs-page">
    <header className="ob-hello">
      <div><p>Consultas das lojas (pagas pelo saldo) e da análise (pagas pela CredMaisPay).{items?.[0] ? ` Preços atualizados em ${formatDateTime(items[0].updated_at)}.` : ""}</p><h1>Consultas de crédito</h1></div>
      <div className="ob-acts">{isAdmin && <form action={refreshBureauCatalog}><button className="ob-btn" type="submit"><RefreshCw size={14} aria-hidden="true" /> Atualizar catálogo</button></form>}</div>
    </header>
    {params.catalogo && <div className="info-banner" role="status">{CATALOG[params.catalogo] ?? CATALOG.failed}</div>}
    {params.ajuste && <div className="info-banner" role="status">Ajuste de saldo registrado.</div>}
    {params.erro && !CONSULT_ERRORS[params.erro] && <div className="form-error" role="alert">{params.erro === "ajuste-saldo" ? "O ajuste deixaria o saldo negativo." : "Confira a loja, o valor (ex.: 50,00 ou -50,00) e o motivo (3 a 300 caracteres)."}</div>}
    <div className="ob-card cs-bar" role="toolbar" aria-label="Ações de consultas">
      <a className="ob-btn" href="#cs-historico">Histórico de consultas</a>
      {isAdmin && <Link className="ob-btn" href="/operador/configuracoes/consultas">Preços e pacotes</Link>}
      <CsvButton filename={`consultas-${month}.csv`} label="Exportar mês" rows={[["Data", "Origem", "Loja", "Documento", "Itens", "Custo (R$)", "Cobrado (R$)", "Situação"], ...list.map((row) => [formatDateTime(row.created_at), row.source === "store" ? "Loja" : row.application_id ? "Análise" : "Avulsa", one(row.stores as { name: string } | { name: string }[] | null)?.name ?? "", `${row.document_type.toUpperCase()} ${maskDocument(row.document)}`, row.items.join(", "), row.provider_cost_cents == null ? "" : (Number(row.provider_cost_cents) / 100).toFixed(2).replace(".", ","), row.source === "store" ? ((Number(row.charged_cents) - Number(row.refunded_cents)) / 100).toFixed(2).replace(".", ",") : "", (BUREAU_STATUS[row.status] ?? [row.status])[0]])]} />
      <form className="cs-month" role="search"><label htmlFor="mes">Mês</label><input id="mes" name="mes" type="month" defaultValue={month} />
        <label htmlFor="consult-store" className="screen-reader-only">Loja</label><select id="consult-store" name="loja" defaultValue={storeFilter}><option value="">Todas as lojas</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
        {origin && <input type="hidden" name="origem" value={origin} />}<button className="ob-btn is-dark" type="submit">Ver</button></form>
      <nav className="ob-chips" aria-label="Origem">{[["", "Todas as origens"], ["store", "Lojas"], ["operator", "Análise"]].map(([value, label]) => <Link key={label} className="ob-chip" href={monthQuery(value ? { origem: value } : {})} aria-current={origin === value ? "true" : undefined}>{label}</Link>)}</nav>
    </div>
    <div className="cs-grid">
      <div className="cs-side">{canConsult && catalog && <section className="ob-card ob-dark cs-term" id="consultar" aria-labelledby="cs-term-title">
        <h2 id="cs-term-title" className="ob-dark-title">$ consultar<span className="cs-cursor" aria-hidden="true" /></h2>
        <p className="cs-line">Consulta avulsa da CredMaisPay, paga por ela. Fica registrada com a finalidade escolhida.</p>
        <form method="get" className="cs-check" role="search">
          <input type="hidden" name="mes" value={month} />{storeFilter && <input type="hidden" name="loja" value={storeFilter} />}{origin && <input type="hidden" name="origem" value={origin} />}
          <label htmlFor="cs-doc">Conferir antes se já existe consulta recente</label>
          <div><input id="cs-doc" name="documento" defaultValue={initialDocument} inputMode="text" autoComplete="off" placeholder="CPF ou CNPJ" /><button className="ob-white-btn" type="submit">Conferir</button></div>
        </form>
        {checkable && (reusable ? <p className="cs-line cs-reuse" role="status">↺ Este documento tem consulta {reusableDays === 0 ? "de hoje" : `de ${reusableDays} dia(s) atrás`}: <Link href={`/operador/consultas/${reusable.id}`}>reaproveitar sem custo</Link></p>
          : <p className="cs-line" role="status">Nenhuma consulta concluída deste documento nos últimos 30 dias.</p>)}
        {params.erro && CONSULT_ERRORS[params.erro] && <div className="form-error" role="alert">{CONSULT_ERRORS[params.erro]}</div>}
        {!catalog.configured ? <p className="cs-line">A chave do birô não está configurada.</p>
          : catalog.items.length === 0 ? <p className="cs-line">Nenhum item de consulta disponível no catálogo.</p>
          : <BureauConsultForm operator items={catalog.items.map((item) => ({ ...item, store_cents: item.price_cents }))} balanceCents={0} initialDocument={initialDocument} bundles={catalog.bundles} preview={catalog.preview} />}
        <p className="cs-line">O resultado do birô não vai para a IA.</p>
      </section>}
        <section className="ob-card" aria-labelledby="cs-wallets"><div className="ob-head"><div><h2 id="cs-wallets">Carteiras das lojas</h2><p>Recargas por Pix menos consultas{lowCount ? ` · ${lowCount} com saldo baixo` : ""}</p></div></div>
          {walletStores.length === 0 ? <div className="ob-ghost">Nenhuma loja cadastrada ainda.</div> : <ul className="cs-wallets">{walletStores.map((store) => {
            const balance = balanceOf.get(store.id) ?? 0;
            const low = balanceOf.has(store.id) && balance < lowLimit(store.id);
            const statement = statementOf(store.id);
            return <li key={store.id} className={`cs-wallet${low ? " is-low" : ""}`}>
              <small>{store.name}{low ? " · saldo baixo" : ""}</small><strong>{formatCents(balance)}</strong><small>{consultsOf(store.id)} consulta(s) no mês · alerta abaixo de {formatCents(lowLimit(store.id))}</small>
              <div className="cs-wallet-acts">
                {isAdmin && <ModalAction label="Ajustar" title={`Ajustar saldo · ${store.name}`} triggerClassName="ob-chip">
                  <form action={adjustStoreCredit} className="boleto-form"><input type="hidden" name="store_id" value={store.id} />
                    <label>Valor (R$; negativo para tirar)<input name="amount" required placeholder="50,00 ou -50,00" /></label>
                    <label>Motivo<input name="reason" required minLength={3} maxLength={300} /></label>
                    <button className="button-primary" type="submit">Registrar ajuste</button></form></ModalAction>}
                <ModalAction label="Extrato" title={`Extrato · ${store.name}`} triggerClassName="ob-chip">
                  {statement.length ? <ul className="cs-statement">{statement.map((row, index) => <li key={`${row.created_at}-${index}`}><span>{LEDGER_KIND[row.kind] ?? row.kind}{row.reason ? ` · ${row.reason}` : ""}<small>{formatDateTime(row.created_at)}</small></span><b>{formatCents(Number(row.amount_cents))}</b><small>saldo {formatCents(Number(row.balance_after_cents))}</small></li>)}</ul>
                    : <p className="form-microcopy">Nenhuma movimentação recente.</p>}</ModalAction>
              </div></li>;
          })}</ul>}
          {(stores ?? []).length > WALLET_LIMIT && <p className="ob-quiet">Mostrando {WALLET_LIMIT} de {(stores ?? []).length} lojas, as com saldo primeiro.</p>}</section></div>
      <div className="cs-main">
        <section className="ob-card" aria-labelledby="cs-cost"><div className="ob-head"><div><h2 id="cs-cost">Custo no mês</h2><p>{month} · {list.length} consulta(s){storeFilter || origin ? " neste filtro" : ""}</p></div><span className="ob-chip">custo no provedor</span></div>
          <div className="cs-money"><span className="ob-big"><CountUp value={storeCost + operatorCost} format="brl" /></span>
            <dl><div><dt>Lojas (custo)</dt><dd>{formatCents(storeCost)}</dd></div><div><dt>Cobrado das lojas</dt><dd>{formatCents(charged)}</dd></div><div><dt>Receita (margem)</dt><dd>{formatCents(charged - storeCost)}</dd></div><div><dt>Análise (CredMaisPay)</dt><dd>{formatCents(operatorCost)}</dd></div></dl></div>
          <svg className="cs-chart" viewBox="0 0 600 160" preserveAspectRatio="none" role="img" aria-label={`Consultas por dia em ${month}: ${list.length} no mês, pico de ${Math.max(0, ...series)} em um dia`}>
            <polyline points="0,150 600,150" stroke="var(--line)" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />
            <polyline className="om-draw" pathLength="1000" points={points} stroke="var(--ink)" strokeWidth="3" fill="none" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          </svg>
          <p className="ob-quiet cs-axis"><span>dia 1</span>{list.length === 0 ? <span>Sem consultas neste mês. A linha se desenha conforme elas chegam.</span> : <span>consultas por dia</span>}<span>dia {dayCount}</span></p></section>
        <section className="ob-card" aria-labelledby="cs-stores"><div className="ob-head"><h2 id="cs-stores">Custo × vendas por loja</h2></div>
          {costRows.length === 0 ? <div className="ob-ghost">Nenhuma loja consultou neste mês. Aqui aparece quanto cada loja custa por venda.</div> : <div className="cs-scroll"><table className="cs-table"><thead><tr><th>Loja</th><th>Consultas</th><th>Custo</th><th>Vendas</th><th>Custo/venda</th></tr></thead>
            <tbody>{costRows.map(([id, row]) => <tr key={id}><td><Link href={`/operador/lojas/${id}`}>{row.name}</Link></td><td>{row.consults}</td><td>{formatCents(row.cost)}</td><td>{row.sales}</td><td>{row.sales ? formatCents(Math.round(row.cost / row.sales)) : "—"}</td></tr>)}</tbody></table></div>}</section>
        
        <section className="ob-card" id="cs-historico" aria-labelledby="cs-hist"><div className="ob-head"><div><h2 id="cs-hist">Consultas do mês</h2><p>{list.length} consulta(s){storeFilter || origin ? " neste filtro; os totais acima são do mês inteiro" : ""}</p></div></div>
      {list.length === 0 ? <div className="ob-ghost">Nenhuma consulta neste mês.</div> : <div className="cs-scroll"><table className="cs-table">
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
      </div>
    </div>
    
  </div>;
}
