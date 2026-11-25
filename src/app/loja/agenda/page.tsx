import { z } from "zod";
import { AgendaContact } from "@/components/store/agenda-contact";
import { formatDateTime } from "@/lib/ui/labels";
import Link from "next/link";
import { CountUp } from "@/components/operator/count-up";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { ListPagination } from "@/components/list-pagination";
import { ErrorNote } from "@/components/ui";
import { StoreCrumb } from "@/components/store/store-crumb";
import { StoreToast } from "@/components/store/store-toast";
import { AFTERSALE_KINDS, INTEREST_STAGES, QUOTATION_STAGES } from "@/lib/store-modules";
import { todayInBrazil } from "@/lib/ui/labels";
import { AGENDA_KINDS, AGENDA_PERIODS, agendaFilters, agendaHref, agendaSourceHref, agendaPeriodLabel } from "@/lib/store/agenda.mjs";
import styles from "./agenda.module.css";

type AgendaItem = {
  id: string; kind: keyof typeof AGENDA_KINDS; source_id: string; customer_name: string; phone: string | null;
  version: string; last_contact: {result:string;created_at:string;responsible_name:string}|null; title: string; due_on: string | null; status: string; sale_id: string | null; customer_id: string | null;
};
type AgendaPage = { items: AgendaItem[]; count: number; today: string };
const PERIODS = ["Atrasado", "Hoje", "Próximo", "Sem data"] as const;

export default async function StoreAgendaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, membership } = await requireStoreCan("vender");
  const canRegisterCustomer = storeCan(membership, "clientes");
  const params = await searchParams, filters = agendaFilters(params);
  const historyId=typeof params.historico==="string" && z.uuid().safeParse(params.historico).success ? params.historico : "";
  const historyKind=typeof params.historico_tipo==="string" && Object.hasOwn(AGENDA_KINDS,params.historico_tipo) ? params.historico_tipo : "";
  const historyPage=Math.max(1,Math.min(1000000,Number(params.contatos)||1));
  const historyResult=historyId&&historyKind ? await client.rpc("store_agenda_contact_history",{p_kind:historyKind,p_id:historyId,p_page:Math.floor(historyPage)}) : null;
  const history=historyResult?.data as {count:number;items:{id:string;result:string;created_at:string;responsible_name:string;next_on:string|null}[]}|null;
  const { data, error } = await client.rpc("store_agenda_page", {
    p_page: filters.page, p_query: filters.query, p_kind: filters.kind, p_period: filters.period,
  });
  const result = data as AgendaPage | null;
  const today = result?.today ?? todayInBrazil();
  const groups = PERIODS.map(label => ({
    label, items: (result?.items ?? []).filter(item => agendaPeriodLabel(item.due_on, today) === label),
  }));
  const listHref = agendaHref(filters, filters.page);
  const hasFilters = filters.query || filters.kind || filters.period !== "open";
  const historyItem = result?.items.find(item => item.source_id === historyId && item.kind === historyKind);
  return <div className="page-content store-list-page ob-page lv-page">
    <header className="ob-hello"><div><StoreCrumb parent="Início" href="/loja">Agenda</StoreCrumb><h1>Agenda da loja</h1><p>Comece pelos contatos atrasados e depois confira os de hoje.</p></div></header>
    <StoreToast message={params.salvo ? "Contato e data atualizados." : null} />
    {params.erro && <ErrorNote>{params.erro==="versao" ? "Este registro mudou. Confira a agenda atualizada antes de tentar novamente." : "Não foi possível salvar. Confira o resultado, a data e seu acesso ao registro."}</ErrorNote>}
    {historyId && historyKind && <section className="ob-card scroll-mt-24" id="contatos">
      <div className="ob-head flex-wrap"><div className="min-w-0 [overflow-wrap:anywhere]"><h2>Histórico de contatos</h2><p>{historyItem?.customer_name && `${historyItem.customer_name} · `}{AGENDA_KINDS[historyKind as keyof typeof AGENDA_KINDS]}</p></div><Link className="ob-btn" href={`${listHref}#atendimentos`}>Voltar à agenda</Link></div>
      {historyResult?.error || !history ? <ErrorNote retry>Não foi possível abrir este histórico. Confira seu acesso e tente novamente.</ErrorNote> : <>
        {!history.items.length && <p className="ob-ghost">Nenhum contato nesta página. Volte à agenda para registrar um contato.</p>}
        <ol className="ob-list">{history.items.map(row => <li key={row.id}><div className="flex-wrap break-words">
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><strong>{row.result}</strong><small className="block text-muted">{row.responsible_name} · {formatDateTime(row.created_at)}</small></span>
          <span>Próximo retorno {row.next_on ? row.next_on.split("-").reverse().join("/") : "sem data"}</span>
        </div></li>)}</ol>
        <ListPagination page={Math.floor(historyPage)} count={history.count} pageSize={25} href={page=>`${listHref}&historico=${historyId}&historico_tipo=${historyKind}&contatos=${page}#contatos`} label="Páginas dos contatos"/>
      </>}
    </section>}
    <section className="panel scroll-mt-24" id="atendimentos">
      <div className="panel-header"><div><h2>Atendimentos em aberto</h2><p>{error ? "Consulta indisponível." : `${result?.count ?? 0} registros no filtro.`} Datas no horário de Brasília.</p></div>{!error && <Link className="button-secondary" href={agendaHref(filters, 1, true)}>Exportar CSV da agenda</Link>}</div>
      <form method="get" className="form-grid p-4 pt-0">
        <label className="form-field form-field-wide">Buscar cliente ou descrição<input name="q" type="search" maxLength={80} defaultValue={filters.query} /></label>
        <label className="form-field">Tipo<select name="tipo" defaultValue={filters.kind}><option value="">Todos os tipos</option>{Object.entries(AGENDA_KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="form-field">Período<select name="periodo" defaultValue={filters.period}>{Object.entries(AGENDA_PERIODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <div className="inline-actions form-field-wide"><button className="button-secondary" type="submit">Filtrar agenda</button>{hasFilters && <Link className="row-subtle-link inline-flex min-h-11 items-center" href="/loja/agenda">Limpar filtros</Link>}</div>
      </form>
      <p className="form-microcopy p-4 pt-0">Sem data reúne registros sem agendamento. Retorno e validade do mesmo orçamento são compromissos separados. Registre o contato ou reagende por aqui; as demais alterações continuam no módulo de origem.</p>
      {error ? <div className="p-4 pt-0"><ErrorNote retry>Não foi possível carregar a agenda. Tente novamente.</ErrorNote></div> : <>
        <ul className={`ob-week om-stagger ${styles.periods}`} aria-label="Compromissos por prazo nesta página">{groups.map(({ label, items }) => <li key={label} className={label === "Hoje" ? "is-today" : ""}><b className={label === "Atrasado" && items.length ? styles.overdue : undefined}><CountUp value={items.length} /></b>{label}</li>)}</ul>
        {!result?.items.length && <div className="empty-state"><p>{hasFilters ? "Nenhum atendimento corresponde a estes filtros. Ajuste a busca para ver outros compromissos." : "Marque um retorno em Orçamentos ou acompanhe uma entrega em Pós-venda para ver os compromissos aqui."}</p>{!hasFilters && <div className="inline-actions mt-3"><Link className="button-secondary" href="/loja/orcamentos">Abrir orçamentos</Link><Link className="button-secondary" href="/loja/pos-venda">Abrir pós-venda</Link></div>}</div>}
        <div className="p-4 pt-0 grid gap-4">{groups.map(({ label, items }) => items.length > 0 && <section key={label} className="lv-agenda-group">
          <h3 className="mb-2">{label} <small className="text-muted">· {items.length} nesta página</small></h3>
          <ul className="grid list-none gap-2 p-0">{items.map(item => {
          const href = agendaSourceHref(item);
          const statuses: Record<string, string> = item.kind === "aftersale" ? AFTERSALE_KINDS : item.kind === "interest" ? INTEREST_STAGES : QUOTATION_STAGES;
          const period = agendaPeriodLabel(item.due_on, today);
          return <li className={`detail-card agenda-card is-${period === "Atrasado" ? "late" : period === "Hoje" ? "today" : period === "Próximo" ? "next" : "none"} grid min-w-0 gap-3 p-3 sm:p-4`} key={item.id}>
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
              <div className="min-w-0 [overflow-wrap:anywhere]"><h4>{item.customer_name}</h4><p>{item.title}</p><p className="text-muted">{AGENDA_KINDS[item.kind]} · {statuses[item.status] ?? item.status}</p></div>
              {item.due_on && <time className="font-semibold" dateTime={item.due_on}>{item.due_on.split("-").reverse().join("/")}</time>}
            </div>
            {item.last_contact && <p className="text-muted [overflow-wrap:anywhere]"><strong>Último contato por {item.last_contact.responsible_name}</strong><br />{item.last_contact.result} · {formatDateTime(item.last_contact.created_at)}</p>}
            <div className={`inline-actions flex-wrap ${styles.contactActions}`}>
              <AgendaContact item={item} today={today} filters={filters} />
              <Link className="row-subtle-link inline-flex min-h-11 items-center" aria-label={`Ver histórico de ${item.customer_name} · ${item.title}`} aria-current={historyId === item.source_id && historyKind === item.kind ? "true" : undefined} href={`${listHref}&historico=${item.source_id}&historico_tipo=${item.kind}#contatos`}>Ver histórico</Link>
              {href && (href !== "/loja/clientes/novo" || canRegisterCustomer) && <Link className="row-subtle-link inline-flex min-h-11 items-center" href={href}>{href === "/loja/clientes/novo" ? "Conferir e cadastrar cliente" : `Abrir ${item.kind === "aftersale" ? "pós-venda" : item.kind === "interest" ? "interesse" : "orçamento"}`}</Link>}
            </div>
          </li>;
        })}</ul></section>)}</div>
        <ListPagination page={filters.page} count={result?.count ?? 0} pageSize={25} href={page => agendaHref(filters, page)} label="Páginas da agenda" />
      </>}
    </section>
  </div>;
}
