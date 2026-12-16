import Link from "next/link";
import { requireOperator } from "@/lib/operator/context";

export async function AdminDeadlineNotice() {
  const { client } = await requireOperator();
  const { data, error } = await client.rpc("operator_deadline_summary");
  if (error || !data) return <aside className="a2-alert is-warning"><span>Não foi possível consultar os prazos.</span> <Link href="/operador/pendencias">Abrir pendências</Link></aside>;
  const counts = data as { overdue: number; overdue_24h: number; today: number };
  if (!counts.overdue && !counts.today) return null;
  return <aside className="a2-deadline-notice" aria-label="Prazos das pendências em que você participa">
    <strong>Prazos</strong>
    <span>{counts.overdue} vencida(s) · {counts.today} para hoje{counts.overdue_24h ? ` · ${counts.overdue_24h} vencida(s) há mais de 24 h` : ""}</span>
    <Link href="/operador/pendencias?filtro=overdue&escopo=participating">Revisar vencidas</Link>
  </aside>;
}
