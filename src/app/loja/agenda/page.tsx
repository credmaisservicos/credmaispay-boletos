import { z } from "zod";
import { AgendaContact } from "@/components/store/agenda-contact";
import { formatDateTime } from "@/lib/ui/labels";
import Link from "next/link";
import { CountUp } from "@/components/operator/count-up";
import { requireStoreCan } from "@/lib/store/context";
import { ListPagination } from "@/components/list-pagination";
import { ErrorNote } from "@/components/ui";
import { StoreToast } from "@/components/store/store-toast";
import { AFTERSALE_KINDS, INTEREST_STAGES, QUOTATION_STAGES } from "@/lib/store-modules";
import { todayInBrazil } from "@/lib/ui/labels";
import { AGENDA_KINDS, AGENDA_PERIODS, agendaFilters, agendaHref, agendaSourceHref, agendaPeriodLabel } from "@/lib/store/agenda.mjs";

type AgendaItem = {
  id: string; kind: keyof typeof AGENDA_KINDS; source_id: string; customer_name: string; phone: string | null;
  version: string; last_contact: {result:string;created_at:string;responsible_name:string}|null; title: string; due_on: string | null; status: string; sale_id: string | null; customer_id: string | null;
};
type AgendaPage = { items: AgendaItem[]; count: number; today: string };

export default async function StoreAgendaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client } = await requireStoreCan("vender");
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
  const PERIODS = ["Atrasado", "Hoje", "Próximo", "Sem data"] as const;
  const countIn = (label: string) => (result?.items ?? []).filter((item) => agendaPeriodLabel(item.due_on, today) === label).length;
  return <div className="page-content store-list-page ob-page lv-page">
    <div className="ob-hello"><div><p>{error ? "Agenda indisponível" : `${countIn("Atrasado")} atrasado(s) · ${countIn("Hoje")} para hoje · ${countIn("Próximo")} nos próximos dias`}</p><h1>Agenda da loja</h1></div><div className="ob-acts"><Link className="ob-btn" href={agendaHref(filters, 1, true)}>Exportar CSV</Link></div></div>
    <p className="ob-quiet">Retornos, validades, interesses e acompanhamentos de pós-venda em aberto.</p>
    <StoreToast message={params.salvo ? "Contato e data atualizados." : null} />
    {params.erro && <ErrorNote>{params.erro==="versao" ? "Este registro mudou. Confira a agenda atualizada antes de tentar novamente." : "Não foi possível salvar. Confira o resultado, a data e seu acesso ao registro."}</ErrorNote>}
    <section className="panel">
      <div className="panel-header"><div><h2>Próximos atendimentos</h2><p>{error ? "Consulta indisponível." : `${result?.count ?? 0} registros no filtro.`} Datas no horário de Brasília.</p></div></div>
      <form method="get" className="form-grid p-4 pt-0">
        <label className="form-field form-field-wide">Buscar cliente ou descrição<input name="q" type="search" maxLength={80} defaultValue={filters.query} /></label>
        <label className="form-field">Tipo<select name="tipo" defaultValue={filters.kind}><option value="">Todos os tipos</option>{Object.entries(AGENDA_KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="form-field">Período<select name="periodo" defaultValue={filters.period}>{Object.entries(AGENDA_PERIODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <div className="inline-actions form-field-wide"><button className="button-primary" type="submit">Filtrar agenda</button><Link className="button-secondary" href="/loja/agenda">Limpar filtros</Link></div>
      </form>
      <p className="form-microcopy p-4 pt-0">Sem data reúne registros sem agendamento. Retorno e validade do mesmo orçamento são compromissos separados. Registre o contato ou reagende por aqui; as demais alterações continuam no módulo de origem.</p>
      {error ? <div className="p-4 pt-0"><ErrorNote retry>Não foi possível carregar a agenda. Tente novamente.</ErrorNote></div> : <>
        <ul className="ob-week om-stagger p-4 pt-0" aria-label="Compromissos por prazo">{PERIODS.map((label) => <li key={label} className={label === "Hoje" ? "is-today" : ""}><b className={label === "Atrasado" ? "text-[var(--bad)]" : ""}><CountUp value={countIn(label)} /></b>{label}{label === "Atrasado" && countIn(label) > 0 && <span className="om-breathe lv-week-flag">ligar primeiro</span>}</li>)}</ul>
        {!result?.items.length && <div className="empty-state"><p>Nenhum atendimento em aberto neste filtro. Os compromissos aparecem aqui quando você marca um retorno num orçamento ou acompanha uma entrega no pós-venda.</p><div className="inline-actions mt-3"><Link className="button-secondary" href="/loja/orcamentos">Abrir orçamentos</Link><Link className="button-secondary" href="/loja/pos-venda">Abrir pós-venda</Link></div></div>}
        <div className="p-4 pt-0 grid gap-4">{PERIODS.map((group) => { const items = (result?.items ?? []).filter((item) => agendaPeriodLabel(item.due_on, today) === group); return items.length > 0 && <div key={group} className="lv-agenda-group"><h2>{group} <small className="text-muted">({items.length})</small></h2><div className="lv-cards om-stagger">{items.map(item => {
          const href = agendaSourceHref(item);
          const statuses: Record<string, string> = item.kind === "aftersale" ? AFTERSALE_KINDS : item.kind === "interest" ? INTEREST_STAGES : QUOTATION_STAGES;
          const period = agendaPeriodLabel(item.due_on, today);
          return <article className={`detail-card agenda-card is-${period === "Atrasado" ? "late" : period === "Hoje" ? "today" : period === "Próximo" ? "next" : "none"}`} key={item.id}>
            <p className="eyebrow">{AGENDA_KINDS[item.kind]}</p><h3>{item.title}</h3><p>{item.customer_name}</p>
            <p><strong>{agendaPeriodLabel(item.due_on, today)}</strong>{item.due_on ? ` · ${item.due_on.split("-").reverse().join("/")}` : " · Agendamento não informado"}</p>
            <p>{statuses[item.status] ?? item.status}</p>
            {item.last_contact && <p className="mt-2">Último contato: {item.last_contact.result}<br/><small>{item.last_contact.responsible_name} · {formatDateTime(item.last_contact.created_at)}</small></p>}
            <AgendaContact item={item} today={today} filters={filters}/>
            <Link className="table-link block mt-3" href={`${agendaHref(filters,filters.page)}&historico=${item.source_id}&historico_tipo=${item.kind}#contatos`}>Histórico de contatos</Link>
            {href && <div className="inline-actions"><Link className="button-secondary" href={href}>{href === "/loja/clientes/novo" ? "Conferir e cadastrar cliente" : `Abrir ${item.kind === "aftersale" ? "pós-venda" : item.kind === "interest" ? "interesse" : "orçamento"}`}</Link></div>}
          </article>;
        })}</div></div>; })}</div>
        <ListPagination page={filters.page} count={result?.count ?? 0} pageSize={25} href={page => agendaHref(filters, page)} label="Páginas da agenda" />
      </>}
    </section>
    {historyId && historyKind && <section className="panel mt-4" id="contatos"><div className="panel-header"><h2>Histórico de contatos</h2></div>
      {historyResult?.error || !history ? <ErrorNote>Não foi possível abrir este histórico. Confira seu acesso.</ErrorNote> : <div className="p-4 pt-0">
        {!history.items.length && <p>Nenhum contato nesta página.</p>}
        {history.items.map(row=><article className="detail-card mb-3" key={row.id}><p>{row.result}</p><p>{row.responsible_name} · {formatDateTime(row.created_at)}</p><p>Próximo retorno: {row.next_on ? row.next_on.split("-").reverse().join("/") : "Sem data"}</p></article>)}
        <ListPagination page={Math.floor(historyPage)} count={history.count} pageSize={25} href={page=>`${agendaHref(filters,filters.page)}&historico=${historyId}&historico_tipo=${historyKind}&contatos=${page}#contatos`} label="Páginas dos contatos"/>
      </div>}
    </section>}
  </div>;
}
