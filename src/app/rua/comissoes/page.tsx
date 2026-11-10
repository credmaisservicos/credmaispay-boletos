import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { fieldGoalMonth } from "@/lib/field-goal-results.mjs";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

type Commission={id:string;sale_id:string;agent_id:string;agent_name:string;kind:string;base_cents:number;rate_bps:number;amount_cents:number;status:string;created_at:string;paid_at:string|null};
type Statement={count:number;pending_cents:number;paid_cents:number;cancelled_cents:number;items:Commission[];agents:{id:string;name:string}[]};
const statuses:Record<string,string>={pending:"Pendente",paid:"Registrada como paga",cancelled:"Cancelada"};

export default async function Commissions({searchParams}:{searchParams:Promise<{mes?:string;pagina?:string;filtro?:string;pessoa?:string}>}) {
  const {client}=await requireRole(["field_agent"]),params=await searchParams;
  const month=fieldGoalMonth(params.mes),page=positivePage(params.pagina);
  const status=params.filtro&&Object.hasOwn(statuses,params.filtro)?params.filtro:"";
  const agent=z.uuid().safeParse(params.pessoa).success?params.pessoa!:"";
  const {data,error}=await client.rpc("field_commission_statement",{p_month:`${month}-01`,p_page:page,p_status:status,p_agent:agent||null});
  const result=!error&&data ? data as Statement : null;
  const href=(next:number)=>`/rua/comissoes?${new URLSearchParams({mes:month,filtro:status,pessoa:agent,pagina:String(next)})}`;
  return <><h1 className="capp-title">Extrato de comissões</h1>
    <p className="capp-muted">Competência pela data de geração da comissão, no horário de Brasília. Taxa e base são as gravadas na venda. A situação paga é o registro interno; esta tela não confirma uma transferência bancária nem realiza pagamentos.</p>
    <details className="capp-card" open={Boolean(params.mes||status||agent)}><summary className="disclosure-button">Filtrar extrato · {month.split("-").reverse().join("/")}</summary>
    <form method="get" className="capp-form">
      <label htmlFor="commission-month">Mês de geração</label><input id="commission-month" type="month" name="mes" min="2020-01" max="2099-12" defaultValue={month} required/>
      <label htmlFor="commission-status">Situação</label><select name="filtro" id="commission-status" defaultValue={status}><option value="">Todas</option>{Object.entries(statuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
      {result && <><label htmlFor="commission-agent">Pessoa</label><select id="commission-agent" name="pessoa" defaultValue={agent}><option value="">Todas as pessoas autorizadas</option>{result.agents.map(person=><option value={person.id} key={person.id}>{person.name}</option>)}</select></>}
      <button className="capp-button is-secondary">Consultar extrato</button>
    </form></details>
    {!result ? <p className="capp-toast is-bad" role="alert">Não foi possível carregar o extrato. Confira os filtros e seu acesso à equipe.</p> : <>
      <section className="capp-card"><h2>Totais no filtro · {result.count} lançamento(s)</h2><p className="capp-muted">Pendentes <strong>{formatCents(result.pending_cents)}</strong> · Registradas como pagas <strong>{formatCents(result.paid_cents)}</strong> · Canceladas <strong>{formatCents(result.cancelled_cents)}</strong></p></section>
      {!result.items.length && <p className="capp-empty">Nenhuma comissão nesta página ou período.</p>}
      <div className="capp-list">{result.items.map(item=><article className="capp-row field-commission-row" key={item.id}>
        <span className="capp-row-main"><strong>{item.agent_name} · {item.kind==="override"?"Comissão de coordenação":"Comissão de venda"}</strong>
          <small title={`Venda #${item.sale_id.toUpperCase()}`}>Venda #{item.sale_id.slice(0,8).toUpperCase()} · base {formatCents(item.base_cents)} · taxa {(item.rate_bps/100).toLocaleString("pt-BR")}%</small>
          <small>Gerada em {formatDateTime(item.created_at)}{item.paid_at ? ` · pagamento registrado em ${formatDateTime(item.paid_at)}` : ""}</small></span>
        <span className="capp-payment-row-end"><strong>{formatCents(item.amount_cents)}</strong><span className={`capp-pill${item.status==="cancelled"?" is-bad":""}`}>{statuses[item.status]??item.status}</span></span>
      </article>)}</div>
      <ListPagination page={page} count={result.count} pageSize={25} href={href} label="Páginas do extrato de comissões"/>
    </>}
  </>;
}
