import Link from "next/link";
import { requireOperator } from "@/lib/operator/context";

export async function OperatorDeadlineAlerts() {
  const {client}=await requireOperator();
  const {data,error}=await client.rpc("operator_deadline_summary");
  if(error || !data) return <p className="info-banner !mx-[22px] !mt-3 !mb-0">Alertas de prazo indisponíveis. <Link className="table-link" href="/operador/pendencias">Consultar pendências</Link></p>;
  const counts=data as {overdue:number;overdue_24h:number;today:number};
  if(!counts.overdue && !counts.today)return null;
  return <aside className="info-banner !mx-[22px] !mt-3 !mb-0" aria-label="Prazos das pendências em que você participa">
    <p><strong>Seus prazos:</strong> {counts.overdue} pendência(s) vencida(s), {counts.today} com prazo até o fim de hoje.</p>
    {counts.overdue_24h>0 && <p><strong>Atenção:</strong> {counts.overdue_24h} estão vencidas há mais de 24 horas. Confira o responsável e combine o próximo passo.</p>}
    <p><Link className="table-link" href="/operador/pendencias?filtro=overdue&escopo=participating">Revisar vencidas</Link> · <Link className="table-link" href="/operador/pendencias?filtro=today&escopo=participating">Ver prazos de hoje</Link></p>
  </aside>;
}
