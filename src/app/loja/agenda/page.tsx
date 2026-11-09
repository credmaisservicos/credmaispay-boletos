import Link from "next/link";
import { requireStoreCan } from "@/lib/store/context";
import { ListPagination } from "@/components/list-pagination";
import { ErrorNote } from "@/components/ui";
import { AFTERSALE_KINDS, INTEREST_STAGES, QUOTATION_STAGES } from "@/lib/store-modules";
import { todayInBrazil } from "@/lib/ui/labels";
import { AGENDA_KINDS, AGENDA_PERIODS, agendaFilters, agendaHref, agendaSourceHref, agendaPeriodLabel } from "@/lib/store/agenda.mjs";

type AgendaItem = {
  id: string; kind: keyof typeof AGENDA_KINDS; source_id: string; customer_name: string;
  title: string; due_on: string | null; status: string; sale_id: string | null; customer_id: string | null;
};
type AgendaPage = { items: AgendaItem[]; count: number; today: string };

export default async function StoreAgendaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client } = await requireStoreCan("vender");
  const filters = agendaFilters(await searchParams);
  const { data, error } = await client.rpc("store_agenda_page", {
    p_page: filters.page, p_query: filters.query, p_kind: filters.kind, p_period: filters.period,
  });
  const result = data as AgendaPage | null;
  const today = result?.today ?? todayInBrazil();
  return <div className="page-content store-list-page">
    <div className="page-heading"><div><p className="eyebrow">Relacionamento</p><h1>Agenda da loja</h1><p>Retornos, validades, interesses e acompanhamentos de pós-venda em aberto.</p></div><Link className="button-secondary" href={agendaHref(filters, 1, true)}>Exportar CSV</Link></div>
    <section className="panel">
      <div className="panel-header"><div><h2>Próximos atendimentos</h2><p>{error ? "Consulta indisponível." : `${result?.count ?? 0} registros no filtro.`} Datas no horário de Brasília.</p></div></div>
      <form method="get" className="form-grid p-4 pt-0">
        <label className="form-field form-field-wide">Buscar cliente ou descrição<input name="busca" type="search" maxLength={80} defaultValue={filters.query} /></label>
        <label className="form-field">Tipo<select name="tipo" defaultValue={filters.kind}><option value="">Todos os tipos</option>{Object.entries(AGENDA_KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="form-field">Período<select name="periodo" defaultValue={filters.period}>{Object.entries(AGENDA_PERIODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <div className="inline-actions form-field-wide"><button className="button-primary" type="submit">Filtrar agenda</button><Link className="button-secondary" href="/loja/agenda">Limpar filtros</Link></div>
      </form>
      <p className="form-microcopy p-4 pt-0">Sem data reúne registros sem agendamento. Retorno e validade do mesmo orçamento são compromissos separados. Atualize cada atendimento no módulo de origem.</p>
      {error ? <div className="p-4 pt-0"><ErrorNote retry>Não foi possível carregar a agenda. Tente novamente.</ErrorNote></div> : <>
        {!result?.items.length && <p className="p-4 pt-0">Nenhum atendimento em aberto neste filtro.</p>}
        <div className="complete-card-list p-4 pt-0">{result?.items.map(item => {
          const href = agendaSourceHref(item);
          const statuses: Record<string, string> = item.kind === "aftersale" ? AFTERSALE_KINDS : item.kind === "interest" ? INTEREST_STAGES : QUOTATION_STAGES;
          return <article className="detail-card" key={item.id}>
            <p className="eyebrow">{AGENDA_KINDS[item.kind]}</p><h3>{item.title}</h3><p>{item.customer_name}</p>
            <p><strong>{agendaPeriodLabel(item.due_on, today)}</strong>{item.due_on ? ` · ${item.due_on.split("-").reverse().join("/")}` : " · Agendamento não informado"}</p>
            <p>{statuses[item.status] ?? item.status}</p>
            {href && <div className="inline-actions"><Link className="button-secondary" href={href}>{href === "/loja/clientes/novo" ? "Conferir e cadastrar cliente" : `Abrir ${item.kind === "aftersale" ? "pós-venda" : item.kind === "interest" ? "interesse" : "orçamento"}`}</Link></div>}
          </article>;
        })}</div>
        <ListPagination page={filters.page} count={result?.count ?? 0} pageSize={25} href={page => agendaHref(filters, page)} label="Páginas da agenda" />
      </>}
    </section>
  </div>;
}
