import { cpfHref, searchTerm } from "@/lib/security/document-ref.mjs";
import { OperatorRelatedNav } from "@/components/operator/related-nav";
import { SearchForm } from "@/components/search-form";
import { ModalAction } from "@/components/modal-action";
import Link from "next/link";
import type { CSSProperties } from "react";
import { removeCpfRestriction } from "@/app/actions/operations";
import { addCpfRestrictionDetailed, editCpfRestriction } from "@/app/actions/credit-lists";
import { CsvButton } from "@/components/operator/csv-button";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { RESTRICTION_CATEGORIES } from "@/lib/operator/restriction-csv.mjs";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { RestrictionImport } from "./restriction-import";
import "./restricoes.css";

const MESSAGES: Record<string, string> = {
  dados: "Informe um CPF com 11 dígitos, o motivo (5 a 500 caracteres) e, se houver, uma validade futura.",
  duplicado: "Este CPF já está na lista.",
  salvar: "Não foi possível incluir o CPF.",
  motivo: "Informe o motivo da retirada (5 a 500 caracteres).",
  remover: "Não foi possível retirar o CPF da lista.",
};
const FILTERS = { aberta: "Com ficha aberta", retirados: "Retirados", vencendo: "Temporárias vencendo" } as const;
type FilterKey = keyof typeof FILTERS;
const SHADE: Record<string, string> = { golpe: "var(--ink)", fraude: "color-mix(in srgb, var(--ink) 62%, var(--surface))", inadimplencia: "color-mix(in srgb, var(--ink) 38%, var(--surface))", outro: "color-mix(in srgb, var(--ink) 18%, var(--surface))" };

type Restriction = { id: string; cpf: string; reason: string; category: string; expires_on: string | null; created_by: string | null; created_at: string; removed_at: string | null; removed_by: string | null; removed_reason: string | null };
const mask = (cpf: string) => `${cpf.slice(0, 3)}.***.***-${cpf.slice(9)}`;
const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const clock = () => Date.now();

/** Internal list of restricted CPFs: only a warning in the analysis; the decision stays human. */
export default async function CpfRestrictionsPage({ searchParams }: { searchParams: Promise<{ erro?: string; salvo?: string; removido?: string; editado?: string; q?: string; f?: string; cat?: string; ref?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canEdit = operatorCan(membership.operator_role, "credit");
  const { term, ref } = searchTerm(params);
  const q = term.replace(/\D/g, "").slice(0, 11);
  const filter = typeof params.f === "string" && Object.hasOwn(FILTERS, params.f) ? params.f as FilterKey : null;
  const category = typeof params.cat === "string" && Object.hasOwn(RESTRICTION_CATEGORIES, params.cat) ? params.cat : null;
  // Active and removed are read apart, so a long removal history never pushes active CPFs out of the list.
  const list = (removedOnes: boolean) => {
    const base = client.from("cpf_restrictions").select("id, cpf, reason, category, expires_on, created_by, created_at, removed_at, removed_by, removed_reason").order("created_at", { ascending: false }).limit(300);
    const scoped = removedOnes ? base.not("removed_at", "is", null) : base.is("removed_at", null);
    return q ? scoped.like("cpf", `%${q}%`) : scoped;
  };
  const [{ data: activeData, error: activeError }, { data: removedData, error: removedError }, { data: operators }, linksResult] = await Promise.all([
    list(false), list(true),
    client.from("user_memberships").select("user_id, display_name").eq("role", "operator").limit(200),
    canEdit ? client.rpc("cpf_restriction_links") : Promise.resolve({ data: [] as unknown[], error: null }),
  ]);
  const error = activeError ?? removedError;
  const active = (activeData ?? []) as Restriction[];
  const removed = (removedData ?? []) as Restriction[];
  const who = new Map((operators ?? []).map((row) => [row.user_id as string, (row.display_name as string | null) ?? "Equipe"]));
  const links = ((linksResult.data ?? []) as { cpf: string; linked_to: string; via: string; last_application_at: string | null }[]);
  const { data: customers } = await selectByIds<{ id: string; cpf: string }>(client, "customers", "id, cpf", active.map((row) => row.cpf), "cpf");
  const { data: applications } = await selectByIds<{ id: string; customer_id: string; protocol: string; status: string; store_id: string }>(client, "applications", "id, customer_id, protocol, status, store_id", customers.map((row) => row.id), "customer_id");
  const { data: stores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", applications.map((row) => row.store_id));
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const cpfByCustomer = new Map(customers.map((row) => [row.id, row.cpf]));
  const openByCpf = new Map<string, { id: string; protocol: string; store: string }[]>();
  for (const application of applications) {
    if (!["submitted", "in_review", "needs_information", "approved"].includes(application.status)) continue;
    const cpf = cpfByCustomer.get(application.customer_id);
    if (cpf) openByCpf.set(cpf, [...(openByCpf.get(cpf) ?? []), { id: application.id, protocol: application.protocol, store: storeName.get(application.store_id) ?? "loja" }]);
  }

  const today = todayInBrazil();
  const soon = todayInBrazil(14);
  const withOpen = active.filter((row) => openByCpf.has(row.cpf));
  const expiring = active.filter((row) => row.expires_on && row.expires_on <= soon);
  let shown = filter === "retirados" ? removed : filter === "aberta" ? withOpen : filter === "vencendo" ? expiring : active;
  if (category) shown = shown.filter((row) => row.category === category);
  const hrefFor = (next: { f?: FilterKey | null; cat?: string | null }) => {
    const search = new URLSearchParams();
    if (ref) search.set("ref", ref); else if (q) search.set("q", q);
    const f = next.f === undefined ? filter : next.f, cat = next.cat === undefined ? category : next.cat;
    if (f) search.set("f", f);
    if (cat) search.set("cat", cat);
    const text = search.toString();
    return `/operador/restricoes${text ? `?${text}` : ""}`;
  };

  const counts = Object.keys(RESTRICTION_CATEGORIES).map((key) => ({ key, label: RESTRICTION_CATEGORIES[key as keyof typeof RESTRICTION_CATEGORIES], total: active.filter((row) => row.category === key).length }));
  let offset = 0;
  const arcs = counts.filter((item) => item.total).map((item) => { const length = Math.round(item.total / active.length * 1000); const arc = { ...item, length, offset }; offset += length; return arc; });
  const timeline = [
    ...active.map((row) => ({ at: row.created_at, kind: "Incluído", row, by: row.created_by, note: RESTRICTION_CATEGORIES[row.category as keyof typeof RESTRICTION_CATEGORIES] ?? row.category })),
    ...removed.flatMap((row) => [{ at: row.created_at, kind: "Incluído", row, by: row.created_by, note: RESTRICTION_CATEGORIES[row.category as keyof typeof RESTRICTION_CATEGORIES] ?? row.category }, ...(row.removed_at ? [{ at: row.removed_at, kind: "Retirado", row, by: row.removed_by, note: row.removed_reason ?? "" }] : [])]),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10);

  const cardOf = (row: Restriction) => {
    const open = openByCpf.get(row.cpf) ?? [];
    const gone = Boolean(row.removed_at);
    const expired = row.removed_reason === "Restrição temporária vencida" || (!gone && Boolean(row.expires_on && row.expires_on < today));
    const ends = row.expires_on && !gone && !expired && Date.parse(`${row.expires_on}T12:00:00-03:00`) - clock() < 14 * 86_400_000;
    return <li key={row.id} className={`rs-card${open.length ? " is-hot" : ""}${gone ? " is-gone" : ""}`} style={{ borderLeftColor: SHADE[row.category] ?? SHADE.outro }}>
      <code>{mask(row.cpf)}</code>
      <span className="ob-chip">{expired ? "Vencida" : gone ? "Retirada" : row.expires_on ? "Temporária" : "Permanente"}</span>
      <span className="ob-chip">{RESTRICTION_CATEGORIES[row.category as keyof typeof RESTRICTION_CATEGORIES] ?? row.category}</span>
      <p className="ob-label">{gone ? `Retirado em ${formatDateTime(row.removed_at!)}${row.removed_by ? ` por ${who.get(row.removed_by) ?? "equipe"}` : ""}` : `por ${row.created_by ? who.get(row.created_by) ?? "equipe" : "sistema"} · ${formatDateTime(row.created_at)}`} · {row.expires_on && !gone ? <span className={ends ? "rs-ends" : undefined}>até {shortDay(row.expires_on)}</span> : gone ? row.removed_reason : "permanente"}</p>
      <p className="rs-reason">{row.reason}</p>
      {open.map((item) => <Link key={item.id} className="ob-chip is-on" href={`/operador/solicitacoes/${item.id}`}>Ficha aberta {item.protocol} · {item.store}</Link>)}
      <div className="rs-acts">
        {!gone && open[0] && <Link className="ob-chip" href={`/operador/solicitacoes/${open[0].id}`}>Abrir ficha</Link>}
        <Link className="ob-chip" href={cpfHref(row.cpf)}>Histórico do CPF</Link>
        {canEdit && !gone && <ModalAction label="Editar" title="Editar restrição" triggerClassName="ob-chip">
          <form action={editCpfRestriction} className="boleto-form"><input type="hidden" name="id" value={row.id} />
            <label>Categoria<select name="category" defaultValue={row.category}>{Object.entries(RESTRICTION_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label>Motivo<textarea name="reason" rows={3} required minLength={5} maxLength={500} defaultValue={row.reason} /></label>
            <label>Validade (vazio = permanente)<input name="expires_on" type="date" min={today} defaultValue={row.expires_on ?? ""} /></label>
            <button className="button-primary" type="submit">Salvar</button>
          </form></ModalAction>}
        {canEdit && !gone && <ModalAction label="Retirar…" title="Retirar CPF da lista" tone="danger" triggerClassName="ob-chip">
          <form action={removeCpfRestriction} className="boleto-form"><input type="hidden" name="id" value={row.id} />
            <label>Motivo da retirada<input name="reason" required minLength={5} maxLength={500} /></label>
            <button className="button-secondary" type="submit">Retirar da lista</button>
          </form></ModalAction>}
      </div>
    </li>;
  };

  return <div className="page-content ob-page rs-page">
    <header className="ob-hello">
      <div><p>Avisam o analista; nunca recusam sozinhas. As lojas não veem esta lista.</p><h1>Restrições de CPF</h1></div>
      {canEdit && <a className="ob-btn is-dark" href="#rs-incluir">+ Incluir CPF</a>}
    </header>
    <OperatorRelatedNav current="restricoes" />
    {params.salvo && <div className="info-banner" role="status">CPF incluído na lista.</div>}
    {params.editado && <div className="info-banner" role="status">Restrição atualizada.</div>}
    {params.removido && <div className="info-banner" role="status">CPF retirado da lista. O histórico fica guardado.</div>}
    {params.erro && <div className="form-error" role="alert">{MESSAGES[params.erro] ?? "Não foi possível concluir. Confira os dados e tente de novo; se continuar, atualize a página."}</div>}
    {error && <ErrorNote retry>Não foi possível carregar a lista.</ErrorNote>}
    <div className="rs-ticker om-ticker ob-dark" aria-label="Alertas de fichas abertas">
      {withOpen.length ? <div>{withOpen.flatMap((row) => (openByCpf.get(row.cpf) ?? []).map((item) => <Link key={`${row.id}-${item.id}`} href={`/operador/solicitacoes/${item.id}`}>⚠ {mask(row.cpf)} tem ficha aberta na {item.store}</Link>))}</div>
        : <p className="ob-quiet">Nenhum CPF da lista com ficha aberta agora. Se um deles enviar uma ficha, o alerta passa por aqui.</p>}
    </div>
    <div className="ob-card rs-bar">
      <SearchForm to="/operador/restricoes" className="ob-search" role="search">
        {filter && <input type="hidden" name="f" value={filter} />}{category && <input type="hidden" name="cat" value={category} />}
        <label className="screen-reader-only" htmlFor="restriction-search">Buscar CPF</label>
        <input id="restriction-search" name="q" inputMode="numeric" defaultValue={q} placeholder="Buscar por CPF" />
        <button className="ob-btn is-dark" type="submit">Buscar</button>
      </SearchForm>
      {canEdit && <CsvButton filename="restricoes.csv" label="Exportar CSV" rows={[["CPF", "Categoria", "Motivo", "Validade", "Incluído em"], ...active.map((row) => [row.cpf, row.category, row.reason, row.expires_on ?? "", row.created_at.slice(0, 10)])]} />}
      {canEdit && <details className="rs-import-box"><summary className="ob-btn">Importar lista (CSV)</summary><RestrictionImport /></details>}
      <nav className="ob-chips" aria-label="Filtros">
        {(Object.keys(FILTERS) as FilterKey[]).map((key) => <Link key={key} className="ob-chip" href={hrefFor({ f: filter === key ? null : key })} aria-current={filter === key ? "true" : undefined}>{FILTERS[key]} · {key === "aberta" ? withOpen.length : key === "retirados" ? removed.length : expiring.length}</Link>)}
        {counts.map((item) => <Link key={item.key} className="ob-chip" href={hrefFor({ cat: category === item.key ? null : item.key })} aria-current={category === item.key ? "true" : undefined}>{item.label} · {item.total}</Link>)}
      </nav>
    </div>
    <div className="rs-grid">
      <div className="rs-main"><section className="ob-card" aria-labelledby="rs-list"><div className="ob-head"><div><h2 id="rs-list">{filter ? FILTERS[filter] : "Lista de atenção"}</h2><p>{active.length === 300 ? "Mostrando os 300 últimos; busque pelo CPF para achar os mais antigos" : `${active.length} em vigor · mais recentes primeiro`}</p></div><span className="ob-chip">{shown.length}</span></div>
        {shown.length ? <ul className="rs-cards om-stagger">{shown.map(cardOf)}</ul>
          : <div className="ob-ghost">{active.length || removed.length ? "Nenhum CPF neste filtro." : `Nenhum CPF na lista${q ? " para esta busca" : ""}. Inclua um CPF com motivo; quem incluiu e quando ficam registrados.`}</div>}
      </section>
      <section className="ob-card" id="rs-incluir" aria-labelledby="rs-add"><div className="ob-head"><div><h2 id="rs-add">Incluir CPF</h2><p>Para fraude confirmada, documento falso ou dívida em aberto com a CredMaisPay. Registre o motivo com fatos.</p></div></div>
      {canEdit ? <form action={addCpfRestrictionDetailed} className="rs-form">
        <div className="form-field"><label htmlFor="restriction-cpf">CPF</label><input id="restriction-cpf" name="cpf" inputMode="numeric" required minLength={11} maxLength={14} autoComplete="off" /></div>
        <div className="form-field"><label htmlFor="restriction-category">Categoria</label><select id="restriction-category" name="category" defaultValue="outro">{Object.entries(RESTRICTION_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
        <div className="form-field"><label htmlFor="restriction-until">Validade (opcional)</label><input id="restriction-until" name="expires_on" type="date" min={todayInBrazil(1)} /></div>
        <div className="form-field rs-wide"><label htmlFor="restriction-reason">Motivo</label><textarea id="restriction-reason" name="reason" rows={3} required minLength={5} maxLength={500} /></div>
        <button className="ob-btn is-dark" type="submit">Incluir na lista</button>
      </form> : <p className="status-explainer">Somente analistas de crédito e administradores alteram a lista.</p>}
    </section></div>
      <div className="rs-side">
        <section className="ob-card" aria-labelledby="rs-donut"><details><summary id="rs-donut">Por categoria</summary>
          <svg className="rs-donut" viewBox="0 0 100 100" role="img" aria-label={active.length ? counts.map((item) => `${item.label} ${item.total}`).join(", ") : "Nenhum CPF em vigor"}>
            <circle cx="50" cy="50" r="38" fill="none" stroke="var(--surface-soft)" strokeWidth="22" />
            {arcs.map((arc) => <circle key={arc.key} className="om-draw" cx="50" cy="50" r="38" fill="none" strokeWidth="22" stroke={SHADE[arc.key]} pathLength="1000" style={{ strokeDasharray: `${Math.max(1, arc.length - 6)} 1000`, "--om-to": -arc.offset } as CSSProperties} />)}
            <text x="50" y="50" textAnchor="middle" dominantBaseline="central" className="rs-donut-n">{active.length}</text>
          </svg>
          <ul className="rs-legend">{counts.map((item) => <li key={item.key}><i style={{ background: SHADE[item.key] }} />{item.label}<b>{item.total}</b></li>)}</ul></details></section>
        <section className="ob-card" aria-labelledby="rs-links"><h2 id="rs-links">CPFs ligados</h2>
          <p className="ob-quiet">Mesmo telefone ou endereço de um CPF da lista. Serve para conferir; nada é bloqueado.</p>
          {links.length ? <ul className="ob-list">{links.map((item) => <li key={`${item.cpf}-${item.linked_to}`}><Link href={cpfHref(item.cpf)}><span className="ob-txt"><strong>{mask(item.cpf)}</strong><small>mesmo {item.via} de {mask(item.linked_to)}{item.last_application_at ? ` · ficha ${formatDateTime(item.last_application_at)}` : ""}</small></span></Link></li>)}</ul>
            : <div className="ob-ghost">{canEdit ? "Nenhum CPF ligado a um CPF da lista." : "Somente a equipe de crédito vê as ligações."}</div>}</section>
        <section className="ob-card" aria-labelledby="rs-time"><details><summary id="rs-time">Linha do tempo</summary>
          {timeline.length ? <ol className="rs-timeline">{timeline.map((item, index) => <li key={`${item.row.id}-${item.kind}-${index}`}><b>{item.kind}</b> {mask(item.row.cpf)} · {item.note}<small>{item.by ? who.get(item.by) ?? "Equipe" : "Sistema"} · {formatDateTime(item.at)}</small></li>)}</ol>
            : <div className="ob-ghost">Inclusões e retiradas aparecem aqui, com quem fez e quando.</div>}</details></section>
      </div>
    </div>
    
  </div>;
}
