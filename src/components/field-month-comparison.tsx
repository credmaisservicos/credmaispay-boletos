import Link from "next/link";
import { compareFieldResults, monthlyChange } from "@/lib/panel-completion.mjs";
import type { FieldGoalResults, FieldGoalResult } from "@/lib/field-goal-results-data";
import { formatCents } from "@/lib/ui/labels";

export function FieldMonthComparison({current,previous,month,previousMonth}:{current:FieldGoalResults;previous:FieldGoalResults|null;month:string;previousMonth:string}) {
  if(!previous)return <section className="capp-card"><h2>Comparação mensal</h2><p>{previousMonth<"2020-01" ? "O mês anterior está fora do período disponível." : "Não foi possível carregar o mês anterior. Tente novamente."}</p></section>;
  const metrics = [["actual_visits","Visitas"],["actual_opportunities","Oportunidades"],["actual_conversions","Oportunidades com venda"],["proposals","Propostas"],["sales","Vendas"],["sales_cents","Valor vendido"]] as const;
  return <section className="capp-section"><h2>Comparação: {month} × {previousMonth}</h2>
    <p className="capp-muted">Meses completos pelos filtros escolhidos. O mês atual ainda está em andamento. A carteira autorizada hoje define os dois períodos; mudanças de equipe podem mudar a comparação.</p>
    {compareFieldResults(current.items,previous.items).map(row=>{
      const a=row.current as FieldGoalResult|null,b=row.previous as FieldGoalResult|null;
      return <article className="capp-card" key={row.seller_id}><h3>{row.name}</h3>
        {metrics.map(([key,label])=>{
          const values=a&&b ? monthlyChange(a[key],b[key]) : null;
          const show=(r:FieldGoalResult|null)=>r ? key==="sales_cents" ? formatCents(r[key]) : String(r[key]) : "Sem registro";
          return <p key={key}><strong>{label}:</strong> {show(a)} · anterior: {show(b)}{values && <> · variação: {values.difference>0?"+":""}{key==="sales_cents" ? formatCents(values.difference) : values.difference}{values.percent===null ? " (sem base percentual)" : ` (${values.percent>0?"+":""}${values.percent}%)`}</>}</p>;
        })}
        {a && <><p className="capp-muted">Posição de hoje: {a.overdue} retorno(s) vencido(s); {a.uncontacted_14d} oportunidade(s) aberta(s) há mais de 14 dias sem contato registrado nos últimos 14 dias.</p><Link className="capp-button is-secondary" href="/rua/agenda">Revisar agenda e registrar contatos</Link></>}
      </article>;
    })}
  </section>;
}
