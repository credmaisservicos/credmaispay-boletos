import { cpfHref, searchTerm } from "@/lib/security/document-ref.mjs";
import Link from "next/link";
import { grantPreapproval, revokePreapproval } from "@/app/actions/preapprovals";
import { editPreapproval, extendPreapprovals, remindStoreAboutOffers, revokePreapprovals } from "@/app/actions/credit-lists";
import { AdminConfirmAction } from "@/components/operator/admin-confirm-action";
import { AdminCsvButton } from "@/components/operator/admin-csv-button";
import { AdminAlert, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPagination, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { ErrorNote } from "@/components/ui";
import { positivePage } from "@/components/list-pagination";
import { requireOperatorPermission } from "@/lib/operator/context";
import { selectByIds } from "@/lib/queries/batch";
import { formatCents, formatCpf, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { CopyMessage } from "./copy-message";
import { OperatorPreapprovalDisclosure } from "./operator-preapproval-disclosure";
import "./operator-preapprovals.css";

const PAGE_SIZE = 50;
const FILTERS = { active: "Em vigor", expiring: "Vencem em 7 dias", history: "Vencidas e revogadas" } as const;
type Filter = keyof typeof FILTERS;
type Row = { id: string; cpf: string; full_name: string | null; amount_cents: number; max_installments: number | null; valid_until: string; note: string | null; created_at: string; revoked_at: string | null; total_count: number };
type Person = { id: string; cpf: string; store_id: string; created_at: string };
type PreapprovalSummary = {
  active_count: number; active_cents: number; largest_cents: number | null; expiring: number;
  recent_count: number; used_count: number;
  stores: { store_id: string; name: string; active: number; offered: number; used: number }[];
};
const MESSAGES: Record<string, string> = { preaprovado: "Não foi possível concluir. Atualize a página e tente de novo.", selecao: "Marque ao menos um cupom.", aviso: "Não foi possível abrir o chamado: nenhum cliente desta loja com oferta em vigor." };
const WHATSAPP = "Olá, {nome}! Aqui é da CredCompras. Você tem crédito pré-aprovado de até {valor} para a sua próxima compra na {loja}, válido até {validade}. Passe na loja ou responda esta mensagem para aproveitar. Toda compra passa pela análise normal.";

/** Pre-approved offers per CPF. An offer shown to stores and customers; every purchase still goes to human analysis. */
export default async function PreapprovalsPage({ searchParams }: { searchParams: Promise<{ q?: string; filtro?: string; pagina?: string; preaprovado?: string; n?: string; erro?: string; sugeridos?: string; ref?: string }> }) {
  const { client } = await requireOperatorPermission("credit");
  const params = await searchParams;
  const { term: q, ref } = searchTerm(params, "q", 80);
  const filter: Filter = typeof params.filtro === "string" && Object.hasOwn(FILTERS, params.filtro) ? params.filtro as Filter : "active";
  const page = positivePage(params.pagina);
  const withSuggestions = params.sugeridos === "1";
  const [{ data, error }, { data: summaryData, error: summaryError }, { data: candidates, error: suggestionsError }] = await Promise.all([
    client.rpc("operator_preapproval_list", { p_query: q, p_filter: filter, p_page: page, p_page_size: PAGE_SIZE }),
    client.rpc("operator_preapproval_summary"),
    withSuggestions ? client.rpc("operator_preapproval_candidates") : Promise.resolve({ data: [], error: null }),
  ]);
  const rows = (data ?? []) as Row[];
  const [reminders, people] = await Promise.all([
    rows.length ? client.from("cpf_preapprovals").select("id, reminded_at").in("id", rows.map((row) => row.id)).not("reminded_at", "is", null) : Promise.resolve({ data: [] }),
    selectByIds<Person>(client, "customers", "id, cpf, store_id, created_at", rows.map((row) => row.cpf), "cpf"),
  ]);
  const remindedOn = new Map((reminders.data ?? []).map((row) => [row.id, row.reminded_at as string]));
  const total = Number(rows[0]?.total_count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const today = todayInBrazil();
  const href = (next: { filtro?: Filter; pagina?: number; sugeridos?: boolean }) => {
    const search = new URLSearchParams();
    if (ref) search.set("ref", ref); else if (q) search.set("q", q);
    const target = next.filtro ?? filter;
    if (target !== "active") search.set("filtro", target);
    if (next.pagina && next.pagina > 1) search.set("pagina", String(next.pagina));
    if (next.sugeridos) search.set("sugeridos", "1");
    const text = search.toString();
    return `/operador/pre-aprovados${text ? `?${text}` : ""}`;
  };
  const self = href({ pagina: page });

  const summary = summaryError ? null : summaryData as PreapprovalSummary | null;
  const activeCount = summary?.active_count ?? 0;
  const totalCents = summary?.active_cents ?? 0;
  const expiringSoon = summary?.expiring ?? 0;
  const recentCount = summary?.recent_count ?? 0;
  const usedCount = summary?.used_count ?? 0;
  const rate = recentCount ? Math.round(usedCount / recentCount * 100) : 0;
  const storeStats = (summary?.stores ?? []).map((entry) => ({
    ...entry, rate: entry.offered ? Math.round(entry.used / entry.offered * 100) : 0,
  }));
  const personOf = new Map<string, Person>();
  for (const person of people.data.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))) {
    if (!personOf.has(person.cpf)) personOf.set(person.cpf, person);
  }
  const { data: storeRows } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", [...personOf.values()].map((row) => row.store_id));
  const storeName = new Map(storeRows.map((row) => [row.id, row.name]));
  const suggestions = (candidates ?? []) as { id: string; cpf: string; full_name: string; store_name: string }[];

  const grantForm = (cpf = "") => <form action={grantPreapproval} className="opa-form">
    <input type="hidden" name="return_to" value={self} />
    <label>CPF<input name="cpf" required inputMode="numeric" autoComplete="off" pattern="\d{3}\.?\d{3}\.?\d{3}-?\d{2}" title="CPF com 11 números" defaultValue={cpf} /></label>
    <label>Valor (R$)<input name="amount" required inputMode="decimal" placeholder="3.000,00" /></label>
    <label>Parcelas no máximo (opcional)<input name="max_installments" inputMode="numeric" pattern="\d{1,2}" /></label>
    <label>Válida até<input name="valid_until" type="date" required min={today} /></label>
    <label>Observação (opcional)<input name="note" maxLength={300} /></label>
    <button className="a2-button is-primary" type="submit">Conceder pré-aprovado</button>
  </form>;

  return <AdminScreen><div className="opa-page">
    <AdminHeading eyebrow="Crédito" title="Pré-aprovados" description="Ofertas válidas para a próxima compra. Cada solicitação continua passando por análise humana." actions={<OperatorPreapprovalDisclosure label="Conceder pré-aprovado" title="Nova oferta">{grantForm()}</OperatorPreapprovalDisclosure>} />
    {params.preaprovado && <AdminAlert tone="success">{({ revogado: "Pré-aprovação revogada.", prorrogado: "Validade prorrogada em 30 dias.", editado: "Pré-aprovação atualizada." } as Record<string, string>)[params.preaprovado] ?? "Pré-aprovação concedida."}{params.n && /^\d+$/.test(params.n) ? ` (${params.n})` : ""}</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{MESSAGES[params.erro] ?? MESSAGES.preaprovado}</AdminAlert>}
    {error && <ErrorNote retry>Não foi possível carregar a lista.</ErrorNote>}
    <AdminPanel className="opa-actions" title="Ações em lote" description="Selecione ofertas em vigor abaixo para aplicar uma alteração.">
      <div className="opa-action-buttons" role="toolbar" aria-label="Ações de pré-aprovados">
      <Link className="a2-button" href={href({ sugeridos: !withSuggestions })}>{withSuggestions ? "Ocultar sugestões" : "Ver sugestões"}</Link>
      <input type="hidden" form="pa-bulk" name="return_to" value={self} />
      <button className="a2-button" type="submit" form="pa-bulk" formAction={extendPreapprovals}>Prorrogar 30 dias</button>
      <button className="a2-button is-danger" type="submit" form="pa-bulk" formAction={revokePreapprovals}>Revogar selecionados</button>
      <AdminCsvButton filename="pre-aprovados.csv" label="Exportar CSV" rows={[["Nome", "CPF", "Valor (R$)", "Parcelas", "Válida até", "Situação"], ...rows.map((row) => [row.full_name ?? "", row.cpf, (Number(row.amount_cents) / 100).toFixed(2).replace(".", ","), row.max_installments ? String(row.max_installments) : "", row.valid_until, row.revoked_at ? "Revogada" : row.valid_until >= today ? "Em vigor" : "Vencida"])]} />
      </div>
    </AdminPanel>
    <AdminPanel className="opa-filter-panel" title="Ofertas" description={`${total} registro(s) · página ${page} de ${totalPages}`}>
      <nav className="opa-tabs" aria-label="Situação das ofertas">{(Object.keys(FILTERS) as Filter[]).map(key => <Link key={key} href={href({ filtro: key })} aria-current={filter === key ? "page" : undefined}>{FILTERS[key]}</Link>)}</nav>
      <form className="opa-search" action="/operador/pre-aprovados" method="get">{filter !== "active" && <input type="hidden" name="filtro" value={filter} />}<label>Buscar por nome ou CPF<input name="q" defaultValue={q} maxLength={100} placeholder="Digite um nome ou CPF" /></label><button className="a2-button is-primary" type="submit">Buscar</button>{(q || ref) && <Link className="a2-button" href={`/operador/pre-aprovados${filter !== "active" ? `?filtro=${filter}` : ""}`}>Limpar</Link>}</form>
    </AdminPanel>
    <form id="pa-bulk" />
    {!error && rows.length === 0 ? <AdminEmpty title={page > 1 ? "Esta página não tem ofertas" : `Nenhuma oferta neste filtro${q ? " para esta busca" : ""}`} />
      : <ul className="opa-coupons">{rows.map((row) => {
        const active = !row.revoked_at && row.valid_until >= today;
        const span = Math.max(1, (Date.parse(`${row.valid_until}T23:59:59-03:00`) - Date.parse(row.created_at)) / 86_400_000);
        const left = Math.max(0, Math.ceil((Date.parse(`${row.valid_until}T23:59:59-03:00`) - Date.parse(`${today}T12:00:00-03:00`)) / 86_400_000));
        const person = personOf.get(row.cpf);
        return <li key={row.id} className={`opa-coupon${active ? "" : " is-off"}${active && left <= 7 ? " is-soon" : ""}`}>
          <div className="opa-coupon-main">
            <div className="opa-coupon-top"><small>{person ? storeName.get(person.store_id) ?? "Loja" : "Sem cadastro em loja"}</small>{active && <label><input type="checkbox" form="pa-bulk" name="selection" value={`${row.id}:${row.valid_until}`} aria-label={`Selecionar ${row.full_name ?? row.cpf}`} /></label>}</div>
            <strong className="opa-amount">{formatCents(Number(row.amount_cents))}</strong>
            <Link className="opa-name" href={`${cpfHref(row.cpf)}#pre-aprovado`}>{row.full_name ?? "CPF sem cadastro"}</Link>
            <small className="opa-muted">CPF {formatCpf(row.cpf)} · {row.max_installments ? `em até ${row.max_installments}x` : "parcelas pela regra da loja"}{row.note ? ` · ${row.note}` : ""}</small>
            <span className="opa-life" role="img" aria-label={active ? `${left} dia(s) de validade` : "Fora da validade"}><i style={{ width: `${active ? Math.min(100, left / span * 100) : 0}%` }} /></span>
            <small className="opa-muted">{row.revoked_at ? "Revogada" : active ? `Vence em ${left} dia(s) · ${formatDay(row.valid_until)}` : `Venceu em ${formatDay(row.valid_until)}`}{remindedOn.has(row.id) ? ` · lembrete enviado em ${new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(remindedOn.get(row.id)!))}` : ""}</small>
          </div>
          <div className="opa-coupon-stub"><b>{row.revoked_at ? "—" : active ? left : 0}</b>dias</div>
          <div className="opa-coupon-actions">
            {active && <form action={extendPreapprovals}><input type="hidden" name="selection" value={`${row.id}:${row.valid_until}`} /><input type="hidden" name="return_to" value={self} /><button className="a2-button" type="submit">Prorrogar 30 dias</button></form>}
            {active && <OperatorPreapprovalDisclosure label="Editar limite" title="Editar limite">
              <form action={editPreapproval} className="opa-form"><input type="hidden" name="id" value={row.id} /><input type="hidden" name="return_to" value={self} />
                <label>Valor (R$)<input name="amount" required inputMode="decimal" defaultValue={(Number(row.amount_cents) / 100).toFixed(2).replace(".", ",")} /></label>
                <label>Parcelas no máximo (opcional)<input name="max_installments" inputMode="numeric" pattern="\d{1,2}" defaultValue={row.max_installments ?? ""} /></label>
                <label>Válida até<input name="valid_until" type="date" required min={today} defaultValue={row.valid_until} /></label>
                <button className="a2-button is-primary" type="submit">Salvar</button></form></OperatorPreapprovalDisclosure>}
            {active && person && <form action={remindStoreAboutOffers}><input type="hidden" name="store_id" value={person.store_id} /><input type="hidden" name="return_to" value={self} /><button className="a2-button" type="submit">Avisar a loja</button></form>}
            <Link className="a2-button" href={`${cpfHref(row.cpf)}#pre-aprovado`}>Ver cliente</Link>
            {active && <AdminConfirmAction action={revokePreapproval} hidden={{ id: row.id, return_to: self }} label="Revogar" warning="A loja e o cliente deixam de ver a oferta." confirmLabel="Confirmo a revogação" />}
          </div>
        </li>;
      })}</ul>}
    {!error && (rows.length || page === 1 ? <AdminPagination page={page} count={total} pageSize={PAGE_SIZE} href={(n) => href({ pagina: n })} label="Paginação" /> : <Link className="a2-button" href={href({ pagina: 1 })}>Primeira página</Link>)}
    {summary ? <>
      <AdminMetrics><AdminMetric label="Valor em ofertas ativas" value={formatCents(totalCents)} hint={`${activeCount} cliente(s)`} /><AdminMetric label="Média por cliente" value={activeCount ? formatCents(Math.round(totalCents / activeCount)) : "—"} /><AdminMetric label="Maior limite" value={summary.largest_cents === null ? "—" : formatCents(summary.largest_cents)} /><AdminMetric label="Vencem em 7 dias" value={expiringSoon} /><AdminMetric label="Conversão em 90 dias" value={`${rate}%`} hint={`${usedCount} de ${recentCount} ofertas viraram venda`} /></AdminMetrics>
      <AdminPanel title="Campanha de recompra" description="Lojas com mais ofertas ativas e conversão das ofertas em vendas.">
        {storeStats.length === 0 ? <AdminEmpty title="Ainda não há ofertas ativas" description="Quando houver ofertas em vigor, as lojas e sua conversão aparecerão aqui." />
          : <ul className="pa-stores">{storeStats.map((store) => <li key={store.store_id}>
            <span className="pa-store-name"><b>{store.name}</b><small>{store.active} ativo(s) · {store.used}/{store.offered} usados</small></span>
            <span className="opa-track" role="img" aria-label={`Conversão de ${store.name}: ${store.rate}%`}><i style={{ width: `${store.rate}%` }} /></span><b>{store.rate}%</b>
            <span className="pa-store-acts">
              {store.active > 0 && <a className="a2-button" href={`/operador/pre-aprovados/campanha?loja=${store.store_id}`}>Baixar lista</a>}
              <form action={remindStoreAboutOffers}><input type="hidden" name="store_id" value={store.store_id} /><input type="hidden" name="return_to" value={self} /><button className="a2-button" type="submit" disabled={!store.active}>Lembrar a loja</button></form>
            </span></li>)}</ul>}
        <CopyMessage text={WHATSAPP} />
      </AdminPanel>
    </> : <ErrorNote retry>Não foi possível carregar os totais de pré-aprovações.</ErrorNote>}
    {withSuggestions && <AdminPanel title="Candidatos sem oferta" description="Clientes com 3 ou mais parcelas pagas e nenhuma em atraso. A concessão continua sendo uma decisão sua.">
      {suggestionsError ? <ErrorNote retry>Não foi possível carregar os candidatos.</ErrorNote> : suggestions.length ? <ul className="opa-suggestions">{suggestions.map((person) => <li key={person.id}><div><span className="opa-person"><strong>{person.full_name}</strong><small>CPF {formatCpf(person.cpf)} · {person.store_name}</small></span>
        <OperatorPreapprovalDisclosure label="Conceder" title={`Conceder a ${person.full_name}`}>{grantForm(person.cpf)}</OperatorPreapprovalDisclosure></div></li>)}</ul>
        : <AdminEmpty title="Nenhum cliente elegível agora" description="Novas sugestões aparecem quando o histórico atender aos critérios." />}</AdminPanel>}
  </div></AdminScreen>;
}
