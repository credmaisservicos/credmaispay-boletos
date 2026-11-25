import Link from "next/link";
import { ErrorNote } from "@/components/ui";
import { FinanceHeading, FinanceSummary } from "@/components/finance-workspace";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { fieldGoalMonth } from "@/lib/field-goal-results.mjs";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

type Commission={id:string;sale_id:string;agent_id:string;agent_name:string;kind:string;base_cents:number;rate_bps:number;amount_cents:number;status:string;created_at:string;paid_at:string|null};
type Statement={count:number;pending_cents:number;paid_cents:number;cancelled_cents:number;items:Commission[];agents:{id:string;name:string}[]};
const statuses:Record<string,string>={pending:"Pendente",paid:"Registrada como paga",cancelled:"Cancelada"};
const rate = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });

export default async function Commissions({searchParams}:{searchParams:Promise<{mes?:string;pagina?:string;filtro?:string;pessoa?:string}>}) {
  const {client}=await requireRole(["field_agent"]),params=await searchParams;
  const month=fieldGoalMonth(params.mes),page=positivePage(params.pagina);
  const status=params.filtro&&Object.hasOwn(statuses,params.filtro)?params.filtro:"";
  const agent=z.uuid().safeParse(params.pessoa).success?params.pessoa!:"";
  const {data,error}=await client.rpc("field_commission_statement",{p_month:`${month}-01`,p_page:page,p_status:status,p_agent:agent||null});
  const result=!error&&data ? data as Statement : null;
  const href=(next:number)=>`/rua/comissoes?${new URLSearchParams({mes:month,filtro:status,pessoa:agent,pagina:String(next)})}`;
  return <div className="ob-page">
    <FinanceHeading title="Extrato de comissões" description={`Comissões geradas em ${month.split("-").reverse().join("/")}, no horário de Brasília. Confira a venda, a base e a taxa de cada lançamento.`} />
    <details className="capp-card" open={Boolean(params.mes||status||agent)}><summary className="disclosure-button">Filtrar extrato · {month.split("-").reverse().join("/")}</summary>
    <form method="get" className="capp-form">
      <label htmlFor="commission-month">Mês de geração</label><input id="commission-month" type="month" name="mes" min="2020-01" max="2099-12" defaultValue={month} required/>
      <label htmlFor="commission-status">Situação</label><select name="filtro" id="commission-status" defaultValue={status}><option value="">Todas</option>{Object.entries(statuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
      {result && <><label htmlFor="commission-agent">Pessoa</label><select id="commission-agent" name="pessoa" defaultValue={agent}><option value="">Todas as pessoas autorizadas</option>{result.agents.map(person=><option value={person.id} key={person.id}>{person.name}</option>)}</select></>}
      <button className="capp-button is-secondary">Consultar extrato</button>
    </form></details>
    {!result ? <ErrorNote retry>Não foi possível carregar o extrato. Os filtros foram mantidos.</ErrorNote> : <>
      <FinanceSummary label="Totais no período e filtros escolhidos" metrics={[
        { label: "Comissões a pagar", value: formatCents(result.pending_cents), detail: "Lançamentos pendentes neste filtro." },
        { label: "Registradas como pagas", value: formatCents(result.paid_cents), detail: "Registro interno da CredMaisPay, sem confirmação bancária." },
        { label: "Canceladas", value: formatCents(result.cancelled_cents), detail: "Fora do total a pagar." },
      ]} />
      <p className="rua-empty">{result.count} lançamento(s) em {month.split("-").reverse().join("/")}{status ? ` · ${statuses[status]}` : ""}{agent ? ` · ${result.agents.find((person) => person.id === agent)?.name ?? "Pessoa selecionada"}` : ""}</p>
      {!result.items.length ? <section className="ob-card"><div className="rua-empty">
        <strong>{result.count > 0 ? "Nenhum lançamento nesta página" : "Nenhuma comissão neste filtro"}</strong>
        <p>{result.count > 0 ? "Volte à primeira página para consultar os lançamentos do período." : "Troque o mês ou limpe os filtros para consultar outros lançamentos."}</p>
        <Link href={result.count > 0 ? href(1) : "/rua/comissoes"} className="ob-btn">{result.count > 0 ? "Voltar à primeira página" : "Ver o mês atual"}</Link>
      </div></section>
      : <section className="ob-card" aria-labelledby="commission-list-title">
        <h2 className="mb-3 font-semibold" id="commission-list-title">Lançamentos</h2>
        <ul className="rua-ledger">{result.items.map((item) => <li className={item.status === "cancelled" ? "is-cancelled" : undefined} key={item.id}>
          <div className="min-w-0">
            <strong title={`Venda #${item.sale_id.toUpperCase()}`}>Venda #{item.sale_id.slice(0, 8).toUpperCase()}</strong>
            <small className="block">{item.agent_name} · {item.kind === "override" ? "Comissão de coordenação" : "Comissão de venda"}</small>
          </div>
          <div className="grid content-start justify-items-end gap-1 text-right tabular-nums">
            <strong>{formatCents(item.amount_cents)}</strong>
            <span className={`rua-pill${item.status === "cancelled" ? " is-bad" : item.status === "paid" ? " is-good" : ""}`}>{statuses[item.status] ?? "Situação indisponível"}</span>
          </div>
          <dl className="col-span-2 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-[var(--line)] pt-2 text-sm lg:grid-cols-4">
            <div><dt className="text-muted">Base da comissão</dt><dd className="m-0 font-semibold tabular-nums">{formatCents(item.base_cents)}</dd></div>
            <div><dt className="text-muted">Taxa aplicada</dt><dd className="m-0 font-semibold tabular-nums">{rate.format(item.rate_bps / 10_000)}</dd></div>
            <div><dt className="text-muted">Gerada em</dt><dd className="m-0"><time dateTime={item.created_at}>{formatDateTime(item.created_at)}</time></dd></div>
            {item.paid_at && <div><dt className="text-muted">Pagamento registrado em</dt><dd className="m-0"><time dateTime={item.paid_at}>{formatDateTime(item.paid_at)}</time></dd></div>}
          </dl>
        </li>)}</ul>
      </section>}
      <ListPagination page={page} count={result.count} pageSize={25} href={href} label="Páginas do extrato de comissões"/>
    </>}
  </div>;
}
