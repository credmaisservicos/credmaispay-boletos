import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { ArrowRight, ClipboardList, MessageCircle, Phone, Search, Store } from "lucide-react";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { registrationMissing, STORE_SEGMENTS, type StoreRegistrationRow } from "@/lib/store/registration";
import { phoneDigits, storeAlerts, storeHealthLevel } from "@/lib/store/health";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { addDays } from "@/lib/ui/dates";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import "./lojas.css";

const ERRORS: Record<string, string> = { cadastro: "Não foi possível cadastrar a loja. Verifique nome e identificador e tente novamente.", convite: "Não foi possível enviar o convite. Confira o e-mail e tente novamente.", usuario: "Não foi possível alterar o acesso do usuário.", loja: "Não foi possível alterar a situação da loja." };
const ORDER: Record<string, string> = { nome: "Nome", atencao: "Mais alertas", vendido: "Mais vendido (30 dias)", atraso: "Maior atraso", abertas: "Mais solicitações abertas" };
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase();

/** Store network: dense list with a side preview (health, numbers and the next step) for the selected store. */
export default async function OperatorStoresPage({ searchParams }: { searchParams: Promise<{ erro?: string; q?: string; filtro?: string; ordem?: string; previa?: string }> }) {
  const { client, membership } = await requireOperator();
  const canReviewSignups = operatorCan(membership.operator_role ?? "admin", "admin");
  const [{ data: stores, error }, { data: memberships }, { data: openApplications }, { data: performance }, signups, params] = await Promise.all([
    client.from("stores").select("id, name, slug, active, created_at, person_type, cnpj, owner_cpf, legal_name, segment, responsible_name, responsible_phone, whatsapp, phone, email, postal_code, address_line, city, state, payout_method").order("name", { ascending: true }),
    client.from("user_memberships").select("user_id, store_id, role, active"),
    client.from("applications").select("store_id").in("status", ["submitted", "in_review", "needs_information"]).limit(2000),
    // Same database aggregation as the management panel (last 30 days; balances are current).
    client.rpc("operator_dashboard", { p_since: addDays(todayInBrazil(), -30) }),
    canReviewSignups
      ? client.from("store_signup_requests").select("id", { count: "exact", head: true }).eq("status", "pending")
      : Promise.resolve({ count: null, error: null }),
    searchParams,
  ]);
  const today = todayInBrazil();
  const counts = new Map<string, { users: number; active: number }>();
  for (const membership of memberships ?? []) {
    if (!membership.store_id) continue;
    const count = counts.get(membership.store_id) ?? { users: 0, active: 0 };
    count.users += 1;
    if (membership.active) count.active += 1;
    counts.set(membership.store_id, count);
  }
  // Same rule the store panel enforces (setup overdue beyond the grace period), checked in the database.
  const billingStates = new Map(await Promise.all((stores ?? []).filter((store) => store.active).map(async (store) => {
    const { data, error } = await client.rpc("store_billing_block", { p_store_id: store.id });
    return [store.id, !error && typeof data === "boolean" ? data : null] as const;
  })));
  const unknownBillingIds = new Set([...billingStates].filter(([, blocked]) => blocked === null).map(([id]) => id));
  const perf = new Map(((performance ?? []) as { store_id: string; sold_cents: number | string; open_cents: number | string; overdue_cents: number | string }[]).map((row) => [row.store_id, { sold: Number(row.sold_cents), open: Number(row.open_cents), overdue: Number(row.overdue_cents) }]));
  const openByStore = new Map<string, number>();
  for (const row of openApplications ?? []) openByStore.set(row.store_id, (openByStore.get(row.store_id) ?? 0) + 1);
  const info = new Map((stores ?? []).map((store) => {
    const p = perf.get(store.id) ?? { sold: 0, open: 0, overdue: 0 };
    const missing = registrationMissing(store as unknown as StoreRegistrationRow).length;
    const alerts = storeAlerts({ active: store.active, blocked: store.active ? billingStates.get(store.id) ?? null : false, hasPayout: Boolean(store.payout_method), missingFields: missing, openCents: p.open, overdueCents: p.overdue, sold30Cents: p.sold, createdOn: (store.created_at ?? today).slice(0, 10), today });
    return [store.id, { p, alerts, level: storeHealthLevel(alerts) }] as const;
  }));
  type StoreRow = NonNullable<typeof stores>[number];
  const has = (store: StoreRow, ...keys: string[]) => (info.get(store.id)?.alerts ?? []).some((alert) => keys.includes(alert.key));
  // Few stores: search and filter in memory.
  const filters = [
    { key: "todas", label: "Todas", test: () => true },
    { key: "atencao", label: "Precisam de atenção", test: (store: StoreRow) => store.active && (info.get(store.id)?.alerts.length ?? 0) > 0 },
    { key: "bloqueadas", label: "Bloqueadas", test: (store: StoreRow) => has(store, "blocked") },
    { key: "semconta", label: "Sem conta de recebimento", test: (store: StoreRow) => store.active && has(store, "no_payout") },
    { key: "incompleto", label: "Cadastro incompleto", test: (store: StoreRow) => store.active && has(store, "incomplete") },
    { key: "vencido", label: "Com atraso", test: (store: StoreRow) => has(store, "overdue", "overdue_high") },
    { key: "semvendas", label: "Sem vendas", test: (store: StoreRow) => has(store, "no_sales") },
    { key: "inativas", label: "Suspensas", test: (store: StoreRow) => !store.active },
  ];
  const rawQuery = queryText(params.q);
  const q = rawQuery.toLocaleLowerCase("pt-BR");
  const filter = filters.find((item) => item.key === params.filtro) ?? filters[0];
  const searched = (stores ?? []).filter((store) => !q || [store.name, store.city].some((value) => value?.toLocaleLowerCase("pt-BR").includes(q)));
  const order = params.ordem && ORDER[params.ordem] ? params.ordem : "nome";
  const filtered = searched.filter(filter.test);
  const alertCount = (store: StoreRow) => info.get(store.id)?.alerts.length ?? 0;
  const visible = order === "nome" ? filtered : [...filtered].sort((a, b) => order === "atencao" ? alertCount(b) - alertCount(a)
    : order === "vendido" ? (perf.get(b.id)?.sold ?? 0) - (perf.get(a.id)?.sold ?? 0)
    : order === "atraso" ? (perf.get(b.id)?.overdue ?? 0) - (perf.get(a.id)?.overdue ?? 0)
    : (openByStore.get(b.id) ?? 0) - (openByStore.get(a.id) ?? 0));
  const hrefFor = (key: string, preview?: string, sort = order) => {
    const search = new URLSearchParams();
    if (key !== "todas") search.set("filtro", key);
    if (rawQuery) search.set("q", rawQuery);
    if (sort !== "nome") search.set("ordem", sort);
    if (preview) search.set("previa", preview);
    const value = search.toString();
    return value ? `/operador/lojas?${value}` : "/operador/lojas";
  };
  // The preview only picks from the stores already loaded for this operator, never from the raw parameter.
  const selected = visible.find((store) => store.id === params.previa) ?? visible[0];
  const activeCount = (stores ?? []).filter((store) => store.active).length;
  const segments = [...new Set((stores ?? []).map((store) => store.segment ?? "outro"))].map((segment) => ({ label: STORE_SEGMENTS[segment] ?? "Outro", value: (stores ?? []).filter((store) => (store.segment ?? "outro") === segment).length })).sort((a, b) => b.value - a.value).slice(0, 6);
  const cities = [...new Set((stores ?? []).flatMap((store) => store.city ? [`${store.city}/${store.state ?? ""}`] : []))].map((city) => ({ label: city, value: (stores ?? []).filter((store) => `${store.city}/${store.state ?? ""}` === city).length })).sort((a, b) => b.value - a.value).slice(0, 6);
  const maxSegment = Math.max(1, ...segments.map((item) => item.value)), maxCity = Math.max(1, ...cities.map((item) => item.value));
  const chips = filters.slice(1, 7).map((item) => ({ ...item, total: searched.filter(item.test).length })).filter((item) => item.total > 0);

  return <div className="page-content ob-page lj-page">
    <header className="ob-hello">
      <div><p>Rede de lojas</p><h1>Lojas</h1></div>
      <div className="ob-acts">
        <a className="ob-btn" href="/operador/exportar-lojas">Exportar CSV</a>
        {canReviewSignups && <Link href="/operador/lojas/cadastros?ver=links#novo-link" className="ob-btn">Gerar link de cadastro</Link>}
        {canReviewSignups && <Link href="/operador/lojas/nova" className="ob-btn is-dark"><span className="ob-btn-icon"><Store size={14} aria-hidden="true" /></span>Cadastrar loja</Link>}
      </div>
    </header>
    {params.erro && <div className="form-error" role="alert">{ERRORS[params.erro] ?? "Não foi possível concluir a ação."}</div>}
    {unknownBillingIds.size > 0 && <ErrorNote retry>Não foi possível consultar o bloqueio financeiro de {unknownBillingIds.size} loja(s). A situação dessas lojas aparece como indisponível; elas não entram na contagem de bloqueadas até a consulta ser recuperada.</ErrorNote>}

    <section className="ob-card ob-dark lj-band om-rise" aria-label="Resumo da rede">
      <div className="lj-band-main"><span className="ob-label">Lojas ativas</span><strong className="ob-big"><CountUp value={activeCount} /></strong><small>{(stores ?? []).length - activeCount > 0 ? `${(stores ?? []).length - activeCount} suspensa(s)` : "Nenhuma suspensa"}</small></div>
      <div className="lj-band-alerts"><span className="ob-label">Alertas da rede</span>
        {chips.length === 0 ? <p className="ob-quiet">Nenhum alerta aberto. Quando uma loja ficar sem conta, bloqueada ou com atraso alto, ela aparece aqui.</p> : <div className="ob-chips">{chips.map((item) => <Link key={item.key} className="ob-chip" href={hrefFor(item.key)} aria-current={filter.key === item.key ? "page" : undefined}>{item.label} <b>{item.total}</b></Link>)}</div>}
      </div>
      {canReviewSignups && <Link href="/operador/lojas/cadastros#pendentes" className="lj-band-signups"><ClipboardList size={18} aria-hidden="true" />
        <span><b>{signups.error || typeof signups.count !== "number" ? "Cadastros recebidos" : signups.count === 0 ? "Nenhum cadastro aguardando" : signups.count === 1 ? "1 cadastro aguarda análise" : `${signups.count} cadastros aguardam análise`}</b><small>{signups.error || typeof signups.count !== "number" ? "Abra a fila para conferir." : "Aprovar, pedir correção ou recusar."}</small></span><ArrowRight size={16} aria-hidden="true" /></Link>}
    </section>

    <div className="lj-main">
      <section className="ob-card lj-list" aria-labelledby="lj-list-title">
        <div className="ob-head"><div><h2 id="lj-list-title">Lojas cadastradas</h2><p>Cada loja só acessa seus próprios clientes, solicitações e antecipações.</p></div><span className="ob-chip is-on">{visible.length}</span></div>
        <form method="get" className="ob-search" role="search">
          <Search size={16} aria-hidden="true" />
          {filter.key !== "todas" && <input type="hidden" name="filtro" value={filter.key} />}
          {order !== "nome" && <input type="hidden" name="ordem" value={order} />}
          <label className="screen-reader-only" htmlFor="store-search">Buscar loja por nome ou cidade</label>
          <input id="store-search" name="q" type="search" defaultValue={rawQuery} placeholder="Buscar por nome ou cidade" />
          <button className="ob-btn is-dark" type="submit">Buscar</button>
        </form>
        <nav className="ob-chips" aria-label="Filtros">{filters.map((item) => <Link key={item.key} className="ob-chip" href={hrefFor(item.key)} aria-current={filter.key === item.key ? "page" : undefined}>{item.label}{item.key === "todas" || item.key === filter.key || searched.some(item.test) ? ` (${searched.filter(item.test).length})` : ""}</Link>)}</nav>
        <nav className="ob-chips" aria-label="Ordenar por"><span className="ob-label lj-sort">Ordenar</span>{Object.entries(ORDER).map(([key, label]) => <Link key={key} className="ob-chip" href={hrefFor(filter.key, undefined, key)} aria-current={order === key ? "page" : undefined}>{label}</Link>)}</nav>
        {error && <p className="panel-error">Não foi possível carregar as lojas.</p>}
        {!error && stores?.length === 0 && <div className="ob-ghost lj-empty"><p>Nenhuma loja ainda. Cadastre a primeira ou envie um link para a loja preencher os próprios dados.</p>{canReviewSignups && <div className="ob-acts"><Link className="ob-btn is-dark" href="/operador/lojas/nova">Cadastrar loja</Link><Link className="ob-btn" href="/operador/lojas/cadastros?ver=links#novo-link">Gerar link de cadastro</Link></div>}</div>}
        {!error && Boolean(stores?.length) && visible.length === 0 && <div className="ob-ghost lj-empty"><p>Nenhuma loja neste filtro.</p><Link className="ob-chip" href="/operador/lojas">Ver todas</Link></div>}
        <ul className="lj-rows om-stagger">
          {visible.map((store) => {
            const { p, alerts, level } = info.get(store.id)!;
            const count = counts.get(store.id) ?? { users: 0, active: 0 };
            const blocked = billingStates.get(store.id) === true;
            const pct = p.open ? Math.min(100, p.overdue / p.open * 100) : 0;
            return <li key={store.id} className={`lj-row is-${level}${selected?.id === store.id ? " is-selected" : ""}`}>
              <Link className="lj-row-main" href={hrefFor(filter.key, store.id)} aria-current={selected?.id === store.id ? "true" : undefined} aria-label={`Ver prévia de ${store.name}`}>
                <span className="lj-initials">{initials(store.name)}</span>
                <span className="lj-name"><strong>{store.name}</strong><small>{store.segment ? STORE_SEGMENTS[store.segment] ?? store.segment : "Segmento não informado"}{store.city ? ` · ${store.city}/${store.state}` : ""}</small></span>
              </Link>
              <span className="lj-state">{!store.active ? <span className="status-pill status-declined">Inativa</span> : unknownBillingIds.has(store.id) ? <span className="status-pill status-review">Situação financeira indisponível</span> : blocked ? <span className="status-pill status-declined">Bloqueada: adesão em atraso</span> : <span className="status-pill status-approved">Ativa</span>}</span>
              <dl className="lj-nums"><div><dt>Vendido 30 dias</dt><dd>{formatCents(p.sold)}</dd></div><div><dt>Carteira</dt><dd>{formatCents(p.open)}</dd></div><div><dt>Vencido</dt><dd className={p.overdue ? "is-hot" : undefined}>{formatCents(p.overdue)}</dd></div></dl>
              <span className="lj-risk" role="img" aria-label={`${Math.round(pct)}% da carteira vencida`}><i style={{ width: `${pct}%` }} /></span>
              <span className="lj-tags">{alerts.filter((alert) => alert.key !== "blocked" && alert.key !== "inactive" && alert.key !== "billing_unknown").slice(0, 3).map((alert) => <span key={alert.key} className={`lj-tag is-${alert.tone}`}>{alert.label}</span>)}{openByStore.get(store.id) ? <span className="lj-tag">{openByStore.get(store.id)} ficha(s) aberta(s)</span> : null}<small>{count.active} de {count.users} usuário(s) ativo(s)</small></span>
            </li>;
          })}
        </ul>
      </section>

      <aside className="lj-side" aria-label="Prévia da loja">
        {selected ? (() => {
          const { p, alerts, level } = info.get(selected.id)!;
          const phone = phoneDigits(selected.responsible_phone ?? selected.whatsapp ?? selected.phone);
          const id = selected.id;
          const next: Record<string, [string, string]> = {
            blocked: [`/operador/mensalidades?loja=${id}&filtro=abertas`, "Cobrar adesão"],
            no_payout: [`/operador/lojas/${id}?aba=config#conta`, "Cadastrar conta"],
            incomplete: [`/operador/lojas/${id}/cadastro`, "Completar cadastro"],
            overdue: [`/operador/cobrancas?loja=${id}`, "Ver cobranças"],
            overdue_high: [`/operador/cobrancas?loja=${id}`, "Ver cobranças"],
            no_sales: [`/operador/suporte?loja=${id}#novo`, "Falar com a loja"],
          };
          return <div className={`ob-card lj-preview is-${level}`}>
            <div className="lj-preview-head"><span className="lj-initials is-big">{initials(selected.name)}</span><div className="min-w-0"><h2>{selected.name}</h2><p className="ob-label">{selected.responsible_name ? `Responsável: ${selected.responsible_name}` : "Responsável não informado"}</p></div></div>
            <p className="lj-level"><span className="lj-level-dot" />{level === "ok" ? "Tudo em dia" : level === "attention" ? "Atenção" : "Ação necessária"}</p>
            {alerts.length === 0 ? <p className="ob-quiet">Sem alertas: cadastro completo, conta de recebimento cadastrada e carteira em dia.</p> : <ul className="lj-alerts">{alerts.map((alert) => <li key={alert.key} className={`is-${alert.tone}`}><span>{alert.label}</span>{next[alert.key] && <Link href={next[alert.key][0]}>{next[alert.key][1]}</Link>}</li>)}</ul>}
            <dl className="lj-preview-nums"><div><dt>Vendido em 30 dias</dt><dd><CountUp value={p.sold} format="brl" /></dd></div><div><dt>Carteira em aberto</dt><dd>{formatCents(p.open)}</dd></div><div><dt>Vencido</dt><dd className={p.overdue ? "is-hot" : undefined}>{formatCents(p.overdue)}</dd></div></dl>
            <div className="lj-contact">
              {phone ? <><a className="ob-btn" href={`tel:+${phone}`}><Phone size={14} aria-hidden="true" />Ligar</a><a className="ob-btn" href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden="true" />WhatsApp</a></> : <p className="ob-quiet">Sem celular do responsável. <Link href={`/operador/lojas/${id}/cadastro`}>Completar cadastro</Link></p>}
            </div>
            <nav className="lj-actions" aria-label={`Ações da loja ${selected.name}`}>
              <Link className="ob-btn is-dark" href={`/operador/lojas/${id}`}>Abrir ficha</Link>
              <Link className="ob-chip" href={`/operador/lojas/${id}?aba=clientes`}>Clientes</Link>
              <Link className="ob-chip" href={`/operador/suporte?loja=${id}#novo`}>Abrir chamado</Link>
              <Link className="ob-chip" href={`/operador/mensalidades?loja=${id}&filtro=todas`}>Mensalidade</Link>
              <Link className="ob-chip" href={`/operador/solicitacoes?loja=${id}`}>Solicitações</Link>
            </nav>
          </div>;
        })() : <div className="ob-card lj-preview"><h2>Prévia da loja</h2><p className="ob-quiet">Escolha uma loja da lista para ver saúde, números e atalhos sem sair daqui.</p></div>}
        <div className="ob-card"><h2>Rede por tipo de loja</h2>
          {segments.length === 0 ? <p className="ob-quiet">Os tipos de loja aparecem aqui depois do primeiro cadastro.</p> : <ul className="ob-bars">{segments.map((item) => <li key={item.label}><div><span>{item.label}</span><span className="ob-track"><i className="om-grow" style={{ width: `${item.value / maxSegment * 100}%` }} /></span><b>{item.value}</b></div></li>)}</ul>}</div>
        <div className="ob-card"><h2>Cidades com mais lojas</h2>
          {cities.length === 0 ? <p className="ob-quiet">Nenhuma loja com cidade cadastrada.</p> : <ul className="ob-bars">{cities.map((item) => <li key={item.label}><div><span>{item.label}</span><span className="ob-track"><i className="om-grow" style={{ width: `${item.value / maxCity * 100}%` }} /></span><b>{item.value}</b></div></li>)}</ul>}</div>
      </aside>
    </div>
  </div>;
}
