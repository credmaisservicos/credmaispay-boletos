import Link from "next/link";
import { ErrorNote } from "@/components/ui";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { fieldGoalMonth } from "@/lib/field-goal-results.mjs";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { FieldEarningsNav } from "../field-nav";

type Commission={id:string;sale_id:string;agent_id:string;agent_name:string;kind:string;base_cents:number;rate_bps:number;amount_cents:number;status:string;created_at:string;paid_at:string|null;payable_at?:string|null;payable_now?:boolean;recovery_status?:string|null};
type Statement={count:number;pending_cents:number;paid_cents:number;cancelled_cents:number;recovered_cents?:number;items:Commission[];agents:{id:string;name:string}[]};
const statuses:Record<string,string>={pending:"Em aberto",paid:"Registrada como paga",cancelled:"Cancelada"};
const recoveryLabels: Record<string,string> = { review: "Venda cancelada · Em revisão", retain: "Venda cancelada · Comissão mantida",
  recovery_due: "Venda cancelada · Devolução pendente", recovered: "Venda cancelada · Devolução confirmada" };
const rate = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });

export default async function Commissions({searchParams}:{searchParams:Promise<{mes?:string;pagina?:string;filtro?:string;pessoa?:string}>}) {
  const {client}=await requireRole(["field_agent"]),params=await searchParams;
  const month=fieldGoalMonth(params.mes),page=positivePage(params.pagina);
  const status=params.filtro&&Object.hasOwn(statuses,params.filtro)?params.filtro:"";
  const agent=z.uuid().safeParse(params.pessoa).success?params.pessoa!:"";
  const {data,error}=await client.rpc("field_commission_statement",{p_month:`${month}-01`,p_page:page,p_status:status,p_agent:agent||null});
  const result=!error&&data ? data as Statement : null;
  const statusLabel = (item: Commission) => item.status === "pending"
    ? !item.payable_at ? "Aguardando condição de pagamento" : item.payable_now ? "Disponível para pagamento" : "Liberação programada"
    : statuses[item.status] ?? "Situação indisponível";
  const href=(next:number)=>`/rua/comissoes?${new URLSearchParams({mes:month,filtro:status,pessoa:agent,pagina:String(next)})}`;
  return <div className="ob-page">
    <div className="ob-hello om-rise"><h1>Extrato de comissões</h1>{result && <div className="ob-acts"><a className="ob-btn" href={`/rua/comissoes/informe?${new URLSearchParams({mes:month,...(agent ? {pessoa:agent} : {})})}`}>Baixar informe mensal em PDF</a></div>}</div>
    <FieldEarningsNav month={month} current="comissoes" />
    <form method="get" className="capp-form rua-statement-filters" aria-label="Filtrar extrato">
      <label>Mês de geração<input id="commission-month" type="month" name="mes" min="2020-01" max="2099-12" defaultValue={month} required /></label>
      <label>Situação<select name="filtro" id="commission-status" defaultValue={status}><option value="">Todas</option>{Object.entries(statuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      {result && (result.agents.length > 1 || agent) && <label>Pessoa<select id="commission-agent" name="pessoa" defaultValue={agent}><option value="">Todas</option>{result.agents.map(person=><option value={person.id} key={person.id}>{person.name}</option>)}</select></label>}
      <button className="ob-btn is-dark" type="submit">Aplicar</button>
    </form>
    {!result ? <ErrorNote retry>Não foi possível carregar o extrato. Os filtros foram mantidos.</ErrorNote> : <>
      <section className="ob-card" aria-label="Totais do extrato">
        <dl className="rua-facts rua-statement-totals">
          <div><dt>Em aberto</dt><dd>{formatCents(result.pending_cents)}</dd></div>
          <div><dt>Registrado como pago</dt><dd>{formatCents(result.paid_cents)}</dd></div>
          <div><dt>Cancelado</dt><dd>{formatCents(result.cancelled_cents)}</dd></div>
          {Number(result.recovered_cents ?? 0) > 0 && <div><dt>Devolução confirmada</dt><dd>{formatCents(Number(result.recovered_cents))}</dd></div>}
        </dl>
      </section>
      {!result.items.length ? <section className="ob-card"><div className="rua-empty">
        <strong>{result.count > 0 ? "Nenhuma comissão nesta página" : "Nenhuma comissão neste filtro"}</strong>
        <Link href={result.count > 0 ? href(1) : "/rua/comissoes"} className="ob-btn">{result.count > 0 ? "Voltar à primeira página" : "Ver o mês atual"}</Link>
      </div></section>
      : <section className="ob-card" aria-labelledby="commission-ledger"><div className="ob-head"><h2 id="commission-ledger">Lançamentos</h2><span className="ob-chip">{result.count}</span></div><ul className="rua-ledger">{result.items.map(item=><li className={item.status==="cancelled"?"is-cancelled":undefined} key={item.id}>
        <strong>{item.agent_name} · {item.kind==="override"?"Comissão de coordenação":"Comissão de venda"}</strong>
        <small title={`Venda #${item.sale_id.toUpperCase()}`}>Venda #{item.sale_id.slice(0,8).toUpperCase()} · base {formatCents(item.base_cents)} · taxa {rate.format(item.rate_bps / 10_000)}<br/>Gerada em <time dateTime={item.created_at}>{formatDateTime(item.created_at)}</time>{item.paid_at && <> · pagamento registrado em <time dateTime={item.paid_at}>{formatDateTime(item.paid_at)}</time></>}
          {item.status === "pending" && item.payable_at && <> · liberação em <time dateTime={item.payable_at}>{formatDateTime(item.payable_at)}</time></>}
          {item.recovery_status && <><br />{recoveryLabels[item.recovery_status]}</>}
        </small>
        <span className="rua-amount"><b>{formatCents(item.amount_cents)}</b><span className={`rua-pill${item.status==="cancelled"?" is-bad":item.status==="paid"?" is-good":""}`}>{statusLabel(item)}</span></span>
      </li>)}</ul></section>}
      <ListPagination page={page} count={result.count} pageSize={25} href={href} label="Páginas do extrato de comissões"/>
    </>}
    <details className="ob-card ob-fold">
      <summary className="disclosure-button">Como o extrato é calculado</summary>
      <p className="rua-empty">O mês segue a data em que a comissão foi gerada, no horário de Brasília. Taxa e base são as gravadas na venda. “Registrada como paga” indica a baixa interna da comissão. A transferência é conferida no extrato bancário.</p>
    </details>
  </div>;
}
