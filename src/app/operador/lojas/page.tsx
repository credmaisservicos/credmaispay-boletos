import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, MessageCircle, Phone, Store } from "lucide-react";
import { z } from "zod";
import { ErrorNote } from "@/components/ui";
import { positivePage } from "@/components/list-pagination";
import { AdminBadge, AdminPagination, AdminScreen } from "@/components/operator/admin-ui";
import { selectAllPages } from "@/lib/queries/batch";
import { registrationMissing, STORE_SEGMENTS, type StoreRegistrationRow } from "@/lib/store/registration";
import { phoneDigits, storeAlerts, storeHealthLevel } from "@/lib/store/health";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { OperatorListSavedFilters } from "@/components/operator/list-saved-filters";
import { loadOperatorListFilters, STORE_FILTER_LABELS } from "@/lib/operator/saved-list-filters";
import { groupStoreDirectory, normalizeStoreDirectorySearch, operatorStoreHref, operatorStoreRegistrationHref, storeDirectoryHref, STORE_DIRECTORY_ORDER } from "@/lib/operator/store-directory.mjs";
import { addDays } from "@/lib/ui/dates";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import "./operator-store-directory.css";

const RedeHead = ({ title, description, eyebrow, actions }: { title: string; description?: ReactNode; eyebrow?: ReactNode; actions?: ReactNode }) => <header className="screen-head"><div className="titles">{eyebrow && <div className="small muted">{eyebrow}</div>}<h1>{title}</h1>{description && <p className="lede">{description}</p>}</div>{actions && <div className="head-actions">{actions}</div>}</header>;
const RedeMetrics = ({ children }: { children: ReactNode }) => <div className="metrics">{children}</div>;
const RedeMetric = ({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: "attn" | "risk" }) => <article className={`metric${tone ? ` ${tone}` : ""}`}><div className="m-label">{label}</div><div className="m-value">{value}</div>{note && <div className="m-note">{note}</div>}</article>;

type DirectoryStore = Partial<StoreRegistrationRow> & {
  id: string; name: string; created_at: string; active: boolean; payout_method: string | null; parent_store_id: string | null;
  city: string | null; state: string | null; address_line: string | null; address_number: string | null;
};
const nonnegativeInteger = z.int().nonnegative();
const directoryMetrics = z.array(z.object({
  store_id: z.guid(),
  sold_cents: nonnegativeInteger,
  open_cents: nonnegativeInteger,
  overdue_cents: nonnegativeInteger,
  open_count: nonnegativeInteger,
  blocked: z.boolean(),
}));

const ERRORS: Record<string, string> = { cadastro: "Não foi possível cadastrar a loja. Verifique nome e identificador e tente novamente.", convite: "Não foi possível enviar o convite. Confira o e-mail e tente novamente.", usuario: "Não foi possível alterar o acesso do usuário.", loja: "Não foi possível alterar a situação da loja." };
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
const locationOf = (store: { city: string | null; state: string | null }) => store.city ? [store.city, store.state].filter(Boolean).join("/") : "";
const addressOf = (store: { address_line: string | null; address_number: string | null }) => store.address_line ? [store.address_line, store.address_number].filter(Boolean).join(", ") : "";

/** Store network: dense list with a side preview (health, numbers and the next step) for the selected store. */
export default async function OperatorStoresPage({ searchParams }: { searchParams: Promise<{ erro?: string; q?: string; filtro?: string; ordem?: string; previa?: string; pagina?: string; filtro_salvo?: string }> }) {
  const { client, membership, user } = await requireOperator();
  const canReviewSignups = operatorCan(membership.operator_role, "admin");
  const today = todayInBrazil();
  const [{ data: stores, error }, snapshot, signups, params, saved] = await Promise.all([
    selectAllPages<DirectoryStore>((from, to) => client.from("stores")
      .select("id, name, slug, active, created_at, person_type, cnpj, owner_cpf, legal_name, segment, responsible_name, responsible_phone, whatsapp, phone, email, postal_code, address_line, address_number, city, state, payout_method, parent_store_id")
      .order("name").order("id").range(from, to), Infinity),
    Promise.resolve().then(() => client.rpc("operator_store_directory_snapshot", { p_since: addDays(today, -30) })).catch(() => null),
    canReviewSignups
      ? client.from("store_signup_requests").select("id", { count: "exact", head: true }).eq("status", "pending")
      : Promise.resolve({ count: null, error: null }),
    searchParams,
    loadOperatorListFilters(client, "lojas", user.id),
  ]);
  const parsedMetrics = directoryMetrics.safeParse(snapshot?.error ? null : snapshot?.data);
  // The list and snapshot can observe a concurrent store creation at different times.
  const knownIds = new Set(stores.map(store => store.id));
  const metricRows = parsedMetrics.success ? parsedMetrics.data.filter(metric => knownIds.has(metric.store_id)) : [];
  const metrics = new Map(metricRows.map(metric => [metric.store_id, metric]));
  const duplicateMetrics = metrics.size !== metricRows.length;
  if (duplicateMetrics) metrics.clear();
  const performanceError = !parsedMetrics.success || duplicateMetrics || metrics.size !== stores.length;
  const unknownBillingIds = new Set(stores.filter((store) => store.active && !metrics.has(store.id)).map((store) => store.id));
  const info = new Map((stores ?? []).map((store) => {
    const metric = metrics.get(store.id);
    const p = { sold: Number(metric?.sold_cents ?? 0), open: Number(metric?.open_cents ?? 0), overdue: Number(metric?.overdue_cents ?? 0) };
    const missing = registrationMissing(store).length;
    const alerts = storeAlerts({ active: store.active, blocked: metric?.blocked ?? null, hasPayout: Boolean(store.payout_method), missingFields: missing, openCents: p.open, overdueCents: p.overdue, sold30Cents: metric ? p.sold : Infinity, createdOn: (store.created_at ?? today).slice(0, 10), today });
    return [store.id, { p, alerts, level: storeHealthLevel(alerts) }] as const;
  }));
  type StoreRow = NonNullable<typeof stores>[number];
  const has = (store: StoreRow, ...keys: string[]) => (info.get(store.id)?.alerts ?? []).some((alert) => keys.includes(alert.key));
  const filters = [
    { key: "todas", test: () => true },
    { key: "atencao", test: (store: StoreRow) => store.active && (info.get(store.id)?.alerts.length ?? 0) > 0 },
    { key: "bloqueadas", test: (store: StoreRow) => has(store, "blocked") },
    { key: "semconta", test: (store: StoreRow) => store.active && has(store, "no_payout") },
    { key: "incompleto", test: (store: StoreRow) => store.active && has(store, "incomplete") },
    { key: "vencido", test: (store: StoreRow) => has(store, "overdue", "overdue_high") },
    { key: "semvendas", test: (store: StoreRow) => has(store, "no_sales") },
    { key: "inativas", test: (store: StoreRow) => !store.active },
  ] as const;
  const rawQuery = queryText(params.q);
  const q = normalizeStoreDirectorySearch(rawQuery);
  const filter = filters.find((item) => item.key === params.filtro) ?? filters[0];
  const storeById = new Map((stores ?? []).map(store => [store.id, store]));
  const searched = (stores ?? []).filter(store => {
    if (!q) return true;
    const parent = store.parent_store_id ? storeById.get(store.parent_store_id) : undefined;
    return [store.name, store.city, addressOf(store), store.slug, parent?.name].some(value => normalizeStoreDirectorySearch(value).includes(q));
  });
  const order = params.ordem && Object.hasOwn(STORE_DIRECTORY_ORDER, params.ordem)
    ? params.ordem as keyof typeof STORE_DIRECTORY_ORDER : "nome";
  const savedSelection = new URLSearchParams({ filtro: filter.key, ordem: order });
  const filtered = searched.filter(filter.test);
  const alertCount = (store: StoreRow) => info.get(store.id)?.alerts.length ?? 0;
  const visible = order === "nome" ? filtered : [...filtered].sort((a, b) => order === "atencao" ? alertCount(b) - alertCount(a)
    : order === "vendido" ? Number(metrics.get(b.id)?.sold_cents ?? 0) - Number(metrics.get(a.id)?.sold_cents ?? 0)
    : order === "atraso" ? Number(metrics.get(b.id)?.overdue_cents ?? 0) - Number(metrics.get(a.id)?.overdue_cents ?? 0)
    : Number(metrics.get(b.id)?.open_count ?? 0) - Number(metrics.get(a.id)?.open_count ?? 0));
  const listQuery = new URLSearchParams();
  if (rawQuery) listQuery.set("q", rawQuery);
  if (filter.key !== "todas") listQuery.set("filtro", filter.key);
  if (order !== "nome") listQuery.set("ordem", order);
  const groups = groupStoreDirectory(stores, visible);
  if (order === "nome") groups.sort((a, b) => a.root.name.localeCompare(b.root.name, "pt-BR"));
  const pageSize = 50;
  const page = positivePage(params.pagina);
  const matchedStores = groups.flatMap(({ root, rootMatches, branches }) => rootMatches ? [root, ...branches] : branches);
  const pageStores = matchedStores.slice((page - 1) * pageSize, page * pageSize);
  const pageGroups = groupStoreDirectory(stores, pageStores);
  const pageHref = (target: number) => {
    const query = new URLSearchParams(listQuery);
    if (target > 1) query.set("pagina", String(target)); else query.delete("pagina");
    return storeDirectoryHref(query.toString());
  };
  if (page > 1) listQuery.set("pagina", String(page));
  const returnQuery = listQuery.toString();
  const firstGroup = pageGroups[0];
  // The preview can also show a matrix presented as context for a matching branch.
  const selected = pageStores.find(store => store.id === params.previa)
    ?? pageGroups.find(group => group.root.id === params.previa)?.root
    ?? (firstGroup?.rootMatches ? firstGroup.root : firstGroup?.branches[0]);
  const selectedParent = selected?.parent_store_id ? storeById.get(selected.parent_store_id) : undefined;
  const selectedGroup = selected ? groups.find(group => group.root.id === selected.id) : undefined;
  const activeCount = (stores ?? []).filter((store) => store.active).length;
  const attentionCount = (stores ?? []).filter(filters[1].test).length;
  const activeFilter = filter.key !== "todas" || order !== "nome";

  const renderStoreRow = (store: StoreRow, label?: string, contextOnly = false) => {
    const { p, alerts, level } = info.get(store.id)!;
    const blocked = metrics.get(store.id)?.blocked === true;
    const segment = store.segment ? STORE_SEGMENTS[store.segment] ?? store.segment : "";
    const meta = [label ?? segment, store.parent_store_id && (addressOf(store) || store.slug), locationOf(store)].filter(Boolean).join(" · ");
    const visibleAlerts = alerts.filter(alert => !["blocked", "inactive", "billing_unknown"].includes(alert.key));
    const [firstAlert] = visibleAlerts;
    const otherAlerts = visibleAlerts.length - 1;
    const open = Number(metrics.get(store.id)?.open_count ?? 0);
    const comparison = order === "vendido" && !performanceError ? `${formatCents(p.sold)} vendidos em 30 dias`
      : order === "atraso" && !performanceError ? `${formatCents(p.overdue)} vencidos`
      : order === "abertas" && !performanceError ? `${open} ${open === 1 ? "solicitação aberta" : "solicitações abertas"}`
      : null;
    const rowTitle = <>
      <span className="lj-initials" aria-hidden="true">{initials(store.name)}</span>
      <span className="lj-name"><strong>{store.name}</strong>{meta && <small>{meta}</small>}</span>
    </>;
    return <div className={`lj-row${contextOnly ? " lj-context" : ` is-${level}`}${selected?.id === store.id ? " is-selected" : ""}`}>
      <Link className="lj-row-main lj-preview-link" href={storeDirectoryHref(returnQuery, store.id)} scroll={false} aria-current={selected?.id === store.id ? "true" : undefined}>{rowTitle}</Link>
      <Link className="lj-row-mobile" href={operatorStoreHref(store.id, { voltar: returnQuery })}>{rowTitle}<ArrowRight size={16} aria-hidden="true" /></Link>
      {!contextOnly && <div className="lj-state">
        {!store.active ? <AdminBadge tone="danger">Inativa</AdminBadge>
          : unknownBillingIds.has(store.id) ? <AdminBadge tone="warning">Financeiro indisponível</AdminBadge>
          : blocked ? <AdminBadge tone="danger">Bloqueada por atraso na adesão</AdminBadge>
          : <AdminBadge tone="success">Ativa</AdminBadge>}
        {firstAlert && <small className={firstAlert.tone === "bad" ? "lj-warning" : undefined}>{firstAlert.label}{otherAlerts > 0 && ` · +${otherAlerts} ${otherAlerts === 1 ? "alerta" : "alertas"}`}</small>}
      </div>}
      {!contextOnly && comparison && <small className="lj-compare">{comparison}</small>}
    </div>;
  };

  const renderStoreTableRow = (store: StoreRow) => {
    const { p, alerts, level } = info.get(store.id)!;
    const blocked = metrics.get(store.id)?.blocked === true;
    const unavailable = performanceError || unknownBillingIds.has(store.id);
    const firstAlert = alerts.find((alert) => !["blocked", "inactive", "billing_unknown"].includes(alert.key));
    return <tr key={store.id} className={selected?.id === store.id ? "row-selected" : undefined}>
      <td><Link href={operatorStoreHref(store.id, { voltar: returnQuery })}><div className="cell-main">{store.name}</div><div className="cell-sub">{[locationOf(store), store.parent_store_id ? "Filial" : "Matriz"].filter(Boolean).join(" · ")}</div></Link></td>
      <td className="r"><strong>{performanceError ? "—" : formatCents(p.sold)}</strong><div className="cell-sub">{performanceError ? "indisponível" : "vendas em 30 dias"}</div></td>
      <td className="r"><strong className={alerts.some((alert) => alert.key.startsWith("overdue")) ? "text-red" : undefined}>{performanceError ? "—" : formatCents(p.overdue)}</strong><div className="cell-sub">{firstAlert?.label ?? "sem alerta"}</div></td>
      <td><span className={`cell-sub ${level === "critical" ? "text-red" : level === "attention" ? "text-orange" : ""}`}>{level === "critical" ? "Atenção" : level === "attention" ? "Revisar" : "Em dia"}</span></td>
      <td>{unavailable ? <span className="badge b-orange">Financeiro indisponível</span> : !store.active ? <span className="badge b-red">Inativa</span> : blocked ? <span className="badge b-red">Bloqueada por atraso na adesão</span> : <span className="badge b-green">Ativa</span>}</td>
      <td><div className="row-actions"><Link className="btn btn-sm btn-primary" href={operatorStoreHref(store.id, { voltar: returnQuery })}>Ver ficha</Link><Link className="btn btn-sm" href={operatorStoreRegistrationHref(store.id, returnQuery)}>Cadastro</Link></div></td>
    </tr>;
  };

  return <AdminScreen><div className="ossd-page">
    <RedeHead eyebrow="Rede CredCompras" title="Lojas" description="Encontre uma unidade, confira pendências e acesse a ficha." actions={<div className="head-actions">{canReviewSignups && <><Link className="btn" href="/operador/exportar-lojas">Exportar CSV</Link><Link className="btn" href="/operador/lojas/cadastros?ver=links#novo-link">Gerar link</Link><Link className="btn btn-primary" href="/operador/lojas/nova"><Store size={15} aria-hidden="true" /> Cadastrar loja</Link></>}</div>} />
    {params.erro && <div className="form-error" role="alert">{Object.hasOwn(ERRORS, params.erro) ? ERRORS[params.erro] : "Não foi possível concluir a ação."}</div>}
    {performanceError && <ErrorNote retry>Não foi possível carregar todos os indicadores da rede. Atualize a página para recuperar os filtros e indicadores financeiros.</ErrorNote>}

    <RedeMetrics>
      <RedeMetric label="Lojas ativas" value={error ? "—" : activeCount} note={`${stores.length} unidades cadastradas`} />
      <RedeMetric label="Precisam de atenção" value={performanceError ? "—" : attentionCount} note="Pendências operacionais ou financeiras" tone={attentionCount ? "attn" : undefined} />
      {canReviewSignups && <RedeMetric label="Cadastros pendentes" value={<Link href="/operador/lojas/cadastros#pendentes">{signups.error || typeof signups.count !== "number" ? "Abrir fila" : signups.count}</Link>} note="Acessar fila de análise" />}
    </RedeMetrics>

    <div className="grid-main-side">
      <section className="card" aria-labelledby="lj-list-title">
        <div className="toolbar"><h2 id="lj-list-title" className="section-title">Lojas cadastradas</h2><span className="small muted">{visible.length} {visible.length === 1 ? "loja" : "lojas"}</span></div>
        <form action="/operador/lojas" method="get" className="toolbar"><label className="search-box"><span className="sr-only">Buscar lojas</span><input className="input" name="q" defaultValue={rawQuery} maxLength={100} placeholder="Nome, cidade ou endereço" /></label><label><span className="sr-only">Situação</span><select className="select" name="filtro" defaultValue={filter.key}>{filters.map(item => <option key={item.key} value={item.key}>{STORE_FILTER_LABELS[item.key]}</option>)}</select></label><label><span className="sr-only">Ordenação</span><select className="select" name="ordem" defaultValue={order}>{Object.entries(STORE_DIRECTORY_ORDER).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><button className="btn btn-primary" type="submit">Aplicar</button>{returnQuery && <Link className="btn" href="/operador/lojas">Limpar</Link>}</form>
        <nav className="tabs" aria-label="Filtrar por situação">{filters.map(item => { const query = new URLSearchParams([...listQuery].filter(([key]) => key !== "filtro" && key !== "pagina")); if (item.key !== "todas") query.set("filtro", item.key); return <Link className={`tab${item.key === filter.key ? " active" : ""}`} key={item.key} href={storeDirectoryHref(query.toString())}>{STORE_FILTER_LABELS[item.key]} <span className="t-count">{searched.filter(item.test).length}</span></Link>; })}</nav>
        <OperatorListSavedFilters scope="lojas" current={savedSelection.toString()} saved={saved} searching={Boolean(rawQuery)} feedback={params.filtro_salvo} />
        {error && <div className="empty"><h3>Não foi possível carregar as lojas</h3></div>}
        {!error && stores?.length === 0 && <div className="empty"><h3>Nenhuma loja ainda</h3><p>Cadastre a primeira ou gere um link de cadastro.</p></div>}
        {!error && Boolean(stores?.length) && visible.length === 0 && <div className="empty"><h3>{rawQuery ? `Nenhuma loja encontrada para “${rawQuery}”.` : "Nenhuma loja neste filtro."}</h3></div>}
        {visible.length > 0 && <div className="table-wrap"><table className="tbl"><thead><tr><th>Loja</th><th className="r">Vendas</th><th className="r">Inadimplência</th><th>Saúde</th><th>Situação</th><th className="r">Ação</th></tr></thead><tbody>{pageStores.filter((store) => !store.parent_store_id || !pageStores.some((parent) => parent.id === store.parent_store_id)).flatMap((root) => [root, ...pageStores.filter((branch) => branch.parent_store_id === root.id)]).map(renderStoreTableRow)}</tbody></table></div>}
        {!error && <AdminPagination page={page} count={visible.length} pageSize={pageSize} href={pageHref} label="Páginas de lojas" />}
      </section>

      {!error && selected && <aside className="card card-pad" aria-label="Prévia da loja">
        {(() => {
          const { p, alerts, level } = info.get(selected.id)!;
          const phone = phoneDigits(selected.responsible_phone ?? selected.whatsapp ?? selected.phone);
          const id = selected.id;
          const next: Partial<Record<string, [string, string]>> = {
            blocked: [operatorStoreHref(id, { aba: "config", voltar: returnQuery }, "#mensalidade"), "Ver adesão em atraso"],
            no_payout: [operatorStoreHref(id, { aba: "config", voltar: returnQuery }, "#conta"), canReviewSignups ? "Configurar recebimento" : "Ver conta de recebimento"],
            incomplete: canReviewSignups ? [operatorStoreRegistrationHref(id, returnQuery), "Completar cadastro"] : undefined,
            overdue: [`/operador/cobrancas?loja=${id}`, "Ver cobranças"],
            overdue_high: [`/operador/cobrancas?loja=${id}`, "Ver cobranças"],
            no_sales: [`/operador/suporte?loja=${id}#novo`, "Falar com a loja"],
          };
          const priority = alerts.find((alert) => next[alert.key]);
          const primary = priority ? next[priority.key] : undefined;
          return <div className={`lj-preview is-${level}`}>
            <div className="lj-preview-head">
              <span className="lj-initials is-big" aria-hidden="true">{initials(selected.name)}</span>
              <div className="min-w-0">
                <h2>{selected.name}</h2>
                {selectedParent ? <p className="lj-meta">Filial de <Link className="table-link" href={operatorStoreHref(selectedParent.id, { voltar: returnQuery })}>{selectedParent.name}</Link></p>
                  : Boolean(selectedGroup?.branchCount) && <p className="lj-meta">Matriz da rede</p>}
                {(addressOf(selected) || locationOf(selected)) && <p className="lj-meta">{[addressOf(selected), locationOf(selected)].filter(Boolean).join(" · ")}</p>}
              </div>
            </div>
            {alerts.length === 0 ? <p className="lj-meta">Nenhum alerta registrado para esta loja.</p> : <ul className="lj-alerts">{alerts.map((alert) => {
              const action = alert === priority ? undefined : next[alert.key];
              return <li key={alert.key} className={`is-${alert.tone}`}><span>{alert.label}</span>{action && <Link href={action[0]}>{action[1]}</Link>}</li>;
            })}</ul>}
            {!performanceError && <dl className="lj-preview-nums"><div><dt>Vendido em 30 dias</dt><dd>{formatCents(p.sold)}</dd></div><div><dt>Carteira em aberto</dt><dd>{formatCents(p.open)}</dd></div><div><dt>Vencido</dt><dd>{formatCents(p.overdue)}</dd></div></dl>}
            <nav className="lj-actions" aria-label={`Ações da loja ${selected.name}`}>
              {primary && <Link className="a2-button is-primary" href={primary[0]}>{primary[1]}</Link>}
              <Link className={`a2-button ${primary ? "is-secondary" : "is-primary"}`} href={operatorStoreHref(id, { voltar: returnQuery })}>Abrir ficha</Link>
            </nav>
            <details className="lj-preview-links">
              <summary className="a2-button is-secondary">Contato e atalhos</summary>
              <p className="lj-meta">{selected.responsible_name ?? "Responsável não informado"}</p>
              <div className="ossd-actions-list">
                {phone && <><a className="a2-button is-secondary" href={`tel:+${phone}`}><Phone size={14} aria-hidden="true" />Ligar</a><a className="a2-button is-secondary" href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden="true" />WhatsApp</a></>}
                <Link className="a2-button is-secondary" href={operatorStoreHref(id, { aba: "clientes", voltar: returnQuery })}>Clientes</Link>
                <Link className="a2-button is-secondary" href={`/operador/suporte?loja=${id}#novo`}>Abrir chamado</Link>
                <Link className="a2-button is-secondary" href={`/operador/mensalidades?loja=${id}&filtro=todas`}>Mensalidade</Link>
                <Link className="a2-button is-secondary" href={`/operador/solicitacoes?loja=${id}`}>Solicitações</Link>
              </div>
            </details>
          </div>;
        })()}
      </aside>}
    </div>
  </div></AdminScreen>;
}
