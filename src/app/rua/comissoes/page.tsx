import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { fieldGoalMonth } from "@/lib/field-goal-results.mjs";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { FieldModuleNav } from "../oportunidades/customer-field-modules-ui";

type Commission={id:string;sale_id:string;agent_id:string;agent_name:string;kind:string;base_cents:number;rate_bps:number;amount_cents:number;status:string;created_at:string;paid_at:string|null};
type Statement={count:number;pending_cents:number;paid_cents:number;cancelled_cents:number;items:Commission[];agents:{id:string;name:string}[]};
const statuses:Record<string,string>={pending:"Pendente",paid:"Registrada como paga",cancelled:"Cancelada"};

export default async function Commissions({searchParams}:{searchParams:Promise<{mes?:string;pagina?:string;situacao?:string;pessoa?:string}>}) {
  const {client}=await requireRole(["field_agent"]),params=await searchParams;
  const month=fieldGoalMonth(params.mes),page=positivePage(params.pagina);
  const status=params.situacao&&Object.hasOwn(statuses,params.situacao)?params.situacao:"";
  const agent=z.uuid().safeParse(params.pessoa).success?params.pessoa!:"";
  const {data,error}=await client.rpc("field_commission_statement",{p_month:`${month}-01`,p_page:page,p_status:status,p_agent:agent||null});
  const result=!error&&data ? data as Statement : null;
  const href=(next:number)=>`/rua/comissoes?${new URLSearchParams({mes:month,situacao:status,pessoa:agent,pagina:String(next)})}`;
  return <><h1 className="capp-title">Extrato de comissões</h1><FieldModuleNav/>
    <p className="capp-muted">Competência pela data de geração da comissão, no horário de Brasília. Taxa e base são as gravadas na venda. A situação paga é o registro interno; esta tela não confirma uma transferência bancária nem realiza pagamentos.</p>
    <form method="get" className="capp-card capp-form">
      <label htmlFor="commission-month">Mês de geração</label><input id="commission-month" type="month" name="mes" min="2020-01" max="2099-12" defaultValue={month} required/>
      <label htmlFor="commission-status">Situação</label><select name="situacao" id="commission-status" defaultValue={status}><option value="">Todas</option>{Object.entries(statuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
      {result && <><label htmlFor="commission-agent">Pessoa</label><select id="commission-agent" name="pessoa" defaultValue={agent}><option value="">Todas as pessoas autorizadas</option>{result.agents.map(person=><option value={person.id} key={person.id}>{person.name}</option>)}</select></>}
      <button className="capp-button is-secondary">Consultar extrato</button>
    </form>
    {!result ? <p className="capp-toast is-bad" role="alert">Não foi possível carregar o extrato. Confira os filtros e seu acesso à equipe.</p> : <>
      <section className="capp-card"><h2>Totais no filtro</h2><p>Pendentes: <strong>{formatCents(result.pending_cents)}</strong></p><p>Registradas como pagas: <strong>{formatCents(result.paid_cents)}</strong></p><p>Canceladas: <strong>{formatCents(result.cancelled_cents)}</strong></p><p>{result.count} lançamento(s).</p></section>
      {!result.items.length && <p className="capp-empty">Nenhuma comissão nesta página ou período.</p>}
      {result.items.map(item=><article className="capp-card" key={item.id}>
        <h2>{item.agent_name} · {item.kind==="override"?"Comissão de coordenação":"Comissão de venda"}</h2>
        <p className="break-all">Venda #{item.sale_id.toUpperCase()}</p>
        <p>Base: {formatCents(item.base_cents)} · taxa aplicada: {(item.rate_bps/100).toLocaleString("pt-BR")}%</p>
        <p>Comissão: <strong>{formatCents(item.amount_cents)}</strong></p><p>{statuses[item.status]??item.status}</p>
        <p>Gerada em {formatDateTime(item.created_at)}{item.paid_at ? ` · Registro de pagamento em ${formatDateTime(item.paid_at)}` : ""}</p>
      </article>)}
      <ListPagination page={page} count={result.count} pageSize={25} href={href} label="Páginas do extrato de comissões"/>
    </>}
  </>;
}
