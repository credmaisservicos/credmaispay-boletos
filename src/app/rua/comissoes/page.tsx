import Link from "next/link";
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
  return <div className="ob-page">
    <div className="ob-hello om-rise"><h1>Extrato de comissões</h1></div>
    <form method="get" className="capp-form rua-statement-filters" aria-label="Filtrar extrato">
      <label>Mês de geração<input id="commission-month" type="month" name="mes" min="2020-01" max="2099-12" defaultValue={month} required /></label>
      <label>Situação<select name="filtro" id="commission-status" defaultValue={status}><option value="">Todas</option>{Object.entries(statuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      {result && (result.agents.length > 1 || agent) && <label>Pessoa<select id="commission-agent" name="pessoa" defaultValue={agent}><option value="">Todas</option>{result.agents.map(person=><option value={person.id} key={person.id}>{person.name}</option>)}</select></label>}
      <button className="ob-btn is-dark" type="submit">Aplicar</button>
    </form>
    {!result ? <p className="capp-toast is-bad" role="alert">Não foi possível carregar o extrato. Confira os filtros e seu acesso à equipe.</p> : <>
      <section className="ob-card" aria-label="Totais do extrato">
        <dl className="rua-facts rua-statement-totals">
          <div><dt>A pagar</dt><dd>{formatCents(result.pending_cents)}</dd></div>
          <div><dt>Registrado como pago</dt><dd>{formatCents(result.paid_cents)}</dd></div>
          <div><dt>Cancelado</dt><dd>{formatCents(result.cancelled_cents)}</dd></div>
        </dl>
      </section>
      {!result.items.length ? <section className="ob-card"><div className="rua-empty"><strong>Nenhuma comissão nesta página ou período</strong>As comissões aparecem aqui quando uma venda sua é feita. Troque o mês ou limpe o filtro para ver outros lançamentos.<Link href="/rua/comissoes" className="ob-btn">Ver o mês atual</Link></div></section>
      : <section className="ob-card" aria-labelledby="commission-ledger"><div className="ob-head"><h2 id="commission-ledger">Lançamentos</h2><span className="ob-chip">{result.count}</span></div><ul className="rua-ledger">{result.items.map(item=><li className={item.status==="cancelled"?"is-cancelled":undefined} key={item.id}>
        <strong>{item.agent_name} · {item.kind==="override"?"Comissão de coordenação":"Comissão de venda"}</strong>
        <small title={`Venda #${item.sale_id.toUpperCase()}`}>Venda #{item.sale_id.slice(0,8).toUpperCase()} · base {formatCents(item.base_cents)} · taxa {(item.rate_bps/100).toLocaleString("pt-BR")}%<br/>Gerada em {formatDateTime(item.created_at)}{item.paid_at ? ` · pagamento registrado em ${formatDateTime(item.paid_at)}` : ""}</small>
        <span className="rua-amount"><b>{formatCents(item.amount_cents)}</b><span className={`rua-pill${item.status==="cancelled"?" is-bad":item.status==="paid"?" is-good":""}`}>{statuses[item.status]??item.status}</span></span>
      </li>)}</ul></section>}
      <ListPagination page={page} count={result.count} pageSize={25} href={href} label="Páginas do extrato de comissões"/>
    </>}
    <details className="ob-card ob-fold">
      <summary className="disclosure-button">Como o extrato é calculado</summary>
      <p className="rua-empty">O mês segue a data em que a comissão foi gerada, no horário de Brasília. Taxa e base são as gravadas na venda. “Registrada como paga” indica a baixa interna da comissão. A transferência é conferida no extrato bancário.</p>
    </details>
  </div>;
}
