import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { ArrowRight, ClipboardList, Search, Store } from "lucide-react";
import { ErrorNote, FilterChips } from "@/components/ui";
import { registrationMissing, STORE_SEGMENTS, type StoreRegistrationRow } from "@/lib/store/registration";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { addDays } from "@/lib/ui/dates";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";

export default async function OperatorStoresPage({ searchParams }: { searchParams: Promise<{ erro?: string; q?: string; filtro?: string; ordem?: string }> }) {
  const { client, membership } = await requireOperator();
  const canReviewSignups = operatorCan(membership.operator_role ?? "admin", "admin");
  const [{ data: stores, error }, { data: memberships }, { data: openApplications }, { data: performance }, signups, params] = await Promise.all([
    client.from("stores").select("id, name, slug, active, created_at, person_type, cnpj, owner_cpf, legal_name, segment, responsible_name, responsible_phone, phone, email, postal_code, address_line, city, state").order("name", { ascending: true }),
    client.from("user_memberships").select("user_id, store_id, role, active"),
    client.from("applications").select("store_id").in("status", ["submitted", "in_review", "needs_information"]).limit(2000),
    // Same database aggregation as the management panel (last 30 days; balances are current).
    client.rpc("operator_dashboard", { p_since: addDays(todayInBrazil(), -30) }),
    canReviewSignups
      ? client.from("store_signup_requests").select("id", { count: "exact", head: true }).eq("status", "pending")
      : Promise.resolve({ count: null, error: null }),
    searchParams,
  ]);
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
  const blockedIds = new Set([...billingStates].filter(([, blocked]) => blocked === true).map(([id]) => id));
  const unknownBillingIds = new Set([...billingStates].filter(([, blocked]) => blocked === null).map(([id]) => id));
  const perf = new Map(((performance ?? []) as { store_id: string; sold_cents: number | string; open_cents: number | string; overdue_cents: number | string }[]).map((row) => [row.store_id, { sold: Number(row.sold_cents), open: Number(row.open_cents), overdue: Number(row.overdue_cents) }]));
  const openByStore = new Map<string, number>();
  for (const row of openApplications ?? []) openByStore.set(row.store_id, (openByStore.get(row.store_id) ?? 0) + 1);
  // Few stores: search and filter in memory.
  const filters = [
    { key: "todas", label: "Todas", test: () => true },
    { key: "incompleto", label: "Cadastro incompleto", test: (store: NonNullable<typeof stores>[number]) => registrationMissing(store as unknown as StoreRegistrationRow).length > 0 },
    { key: "bloqueadas", label: "Bloqueadas", test: (store: NonNullable<typeof stores>[number]) => blockedIds.has(store.id) },
    { key: "inativas", label: "Inativas", test: (store: NonNullable<typeof stores>[number]) => !store.active },
  ];
  const rawQuery = queryText(params.q);
  const q = rawQuery.toLocaleLowerCase("pt-BR");
  const filter = filters.find((item) => item.key === params.filtro) ?? filters[0];
  const searched = (stores ?? []).filter((store) => !q || [store.name, store.city].some((value) => value?.toLocaleLowerCase("pt-BR").includes(q)));
  const ORDER: Record<string, string> = { nome: "Nome", vendido: "Mais vendido (30 dias)", atraso: "Maior atraso", abertas: "Mais solicitações abertas" };
  const order = params.ordem && ORDER[params.ordem] ? params.ordem : "nome";
  const incomplete = (stores ?? []).filter(filters[1].test).length;
  const filtered = searched.filter(filter.test);
  const visible = order === "nome" ? filtered : [...filtered].sort((a, b) => order === "vendido" ? (perf.get(b.id)?.sold ?? 0) - (perf.get(a.id)?.sold ?? 0)
    : order === "atraso" ? (perf.get(b.id)?.overdue ?? 0) - (perf.get(a.id)?.overdue ?? 0)
    : (openByStore.get(b.id) ?? 0) - (openByStore.get(a.id) ?? 0));
  const hrefFor = (key: string) => {
    const search = new URLSearchParams();
    if (key !== "todas") search.set("filtro", key);
    if (rawQuery) search.set("q", rawQuery);
    if (order !== "nome") search.set("ordem", order);
    const value = search.toString();
    return value ? `/operador/lojas?${value}` : "/operador/lojas";
  };

  return <div className="page-content">
      <div className="page-heading"><div><p className="eyebrow">Lojas</p><h1>Lojas</h1><p>Cadastre lojas, convide usuários e controle o acesso a cada unidade.</p></div><div className="inline-actions"><a className="button-secondary" href="/operador/exportar-lojas">Exportar CSV</a>{canReviewSignups && <Link href="/operador/lojas/nova" className="button-primary"><Store size={14} /> Cadastrar loja</Link>}</div></div>
      {params.erro && <div className="form-error mb-4" role="alert">{({ cadastro: "Não foi possível cadastrar a loja. Verifique nome e identificador e tente novamente.", convite: "Não foi possível enviar o convite. Confira o e-mail e tente novamente.", usuario: "Não foi possível alterar o acesso do usuário.", loja: "Não foi possível alterar a situação da loja." } as Record<string, string>)[params.erro] ?? "Não foi possível concluir a ação."}</div>}
      {canReviewSignups && <section className="panel store-signup-entry" aria-labelledby="store-signups-heading">
        <div className="panel-header">
          <div>
            <h2 id="store-signups-heading"><ClipboardList size={18} aria-hidden="true" />Cadastros recebidos {typeof signups.count === "number" && !signups.error && <span className="count-pill" aria-label={`${signups.count} aguardando aprovação`}>{signups.count}</span>}</h2>
            <p>{signups.error || typeof signups.count !== "number" ? "Não foi possível consultar a quantidade. Abra a fila para conferir os cadastros." : signups.count === 0 ? "Nenhum cadastro aguardando aprovação." : `${signups.count === 1 ? "1 cadastro aguarda" : `${signups.count} cadastros aguardam`} sua revisão e aprovação.`}</p>
            <p>As lojas enviam seus dados pelo site ou por link. Revise, aprove, devolva para correção ou recuse com motivo.</p>
          </div>
          <div className="inline-actions">
            <Link href="/operador/lojas/cadastros#pendentes" className="button-primary">Revisar cadastros <ArrowRight size={15} aria-hidden="true" /></Link>
            <Link href="/operador/lojas/cadastros#novo-link" className="button-secondary">Gerar link de cadastro</Link>
          </div>
        </div>
      </section>}
      {unknownBillingIds.size > 0 && <ErrorNote retry>Não foi possível consultar o bloqueio financeiro de {unknownBillingIds.size} loja(s). A situação dessas lojas aparece como indisponível; elas não entram na contagem de bloqueadas até a consulta ser recuperada.</ErrorNote>}
      <div className="stores-layout">
        <section className="panel">
          <div className="panel-header"><div><h2>Lojas cadastradas</h2><p>Cada loja só acessa seus próprios clientes, solicitações e antecipações.</p></div><span className="count-pill">{visible.length}</span></div>
          {error && <p className="panel-error">Não foi possível carregar as lojas.</p>}
          <form method="get" className="search-form" role="search">
            {filter.key !== "todas" && <input type="hidden" name="filtro" value={filter.key} />}
            <label className="screen-reader-only" htmlFor="store-search">Buscar loja por nome ou cidade</label>
            <input id="store-search" name="q" type="search" defaultValue={rawQuery} placeholder="Nome ou cidade" />
            <label className="screen-reader-only" htmlFor="store-order">Ordenar por</label>
            <select id="store-order" name="ordem" defaultValue={order}>{Object.entries(ORDER).map(([key, label]) => <option key={key} value={key}>Ordenar: {label}</option>)}</select>
            <button className="button-secondary" type="submit"><Search size={14} /> Buscar</button>
          </form>
          {incomplete > 0 && filter.key !== "incompleto" && <div className="info-banner" role="status">{incomplete === 1 ? "1 loja está com o cadastro incompleto." : `${incomplete} lojas estão com o cadastro incompleto.`} <Link className="table-link action-control" href={hrefFor("incompleto")}>Ver quais</Link></div>}
          <FilterChips active={filter.key} items={filters.map((item) => ({ key: item.key, label: item.label, href: hrefFor(item.key), count: searched.filter(item.test).length }))} />
          {!error && stores?.length === 0 && <p className="empty-state">Nenhuma loja ainda.{canReviewSignups && <> <Link className="table-link action-control" href="/operador/lojas/nova">Cadastrar loja</Link></>}</p>}
          {!error && Boolean(stores?.length) && visible.length === 0 && <p className="empty-state">Nenhuma loja neste filtro.</p>}
          <div className="store-list">
            {visible.map((store) => {
              const count = counts.get(store.id) ?? { users: 0, active: 0 };
              return <Link href={`/operador/lojas/${store.id}`} className="store-list-item" key={store.id}>
                <span className="store-avatar"><Store size={17} /></span><span className="store-list-main"><strong>{store.name}</strong><small>{store.segment ? `${STORE_SEGMENTS[store.segment] ?? store.segment} · ` : ""}{store.city ? `${store.city}/${store.state} · ` : ""}{count.active} de {count.users} usuário{count.users === 1 ? "" : "s"} ativo{count.active === 1 ? "" : "s"}{openByStore.get(store.id) ? ` · ${openByStore.get(store.id)} solicitação(ões) aberta(s)` : ""}</small>{(perf.get(store.id)?.sold || perf.get(store.id)?.open) ? <small className="store-metrics">Vendido (30 dias) <b>{formatCents(perf.get(store.id)!.sold)}</b> · Em aberto <b>{formatCents(perf.get(store.id)!.open)}</b> · Vencido <b className={perf.get(store.id)!.overdue ? "is-bad" : undefined}>{formatCents(perf.get(store.id)!.overdue)}</b></small> : null}</span>{filter.key === "incompleto" && <span className="status-pill status-pending">Cadastro incompleto</span>}<span className={`status-pill ${!store.active || blockedIds.has(store.id) ? "status-declined" : unknownBillingIds.has(store.id) ? "status-pending" : "status-approved"}`}>{!store.active ? "Suspensa" : blockedIds.has(store.id) ? "Bloqueada: adesão em atraso" : unknownBillingIds.has(store.id) ? "Bloqueio financeiro indisponível" : "Ativa"}</span><ArrowRight size={15} />
              </Link>;
            })}
          </div>
        </section>
      </div>
  </div>;
}
