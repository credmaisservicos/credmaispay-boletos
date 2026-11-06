import { CalendarOff } from "lucide-react";
import { addHoliday, removeHoliday } from "@/app/actions/wave2";
import { ConfirmAction } from "@/components/confirm-action";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatDay, todayInBrazil } from "@/lib/ui/labels";

/** Holidays: the store is warned when the first due date falls on one (or on a weekend). */
export default async function HolidaysPage({ searchParams }: { searchParams: Promise<{ salvo?: string; erro?: string }> }) {
  const { client, membership } = await requireOperator();
  const canEdit = operatorCan(membership.operator_role ?? "admin", "admin");
  const params = await searchParams;
  const { data } = await client.from("holidays").select("day, name").gte("day", todayInBrazil(-30)).order("day").limit(200);
  return <div className="settings-holidays">
    <div className="page-heading"><div><p className="eyebrow">Sistema</p><h1>Feriados</h1><p>Usados para avisar a loja quando o 1º vencimento cai em feriado ou fim de semana. Inclua os feriados municipais das cidades das lojas.</p></div></div>
    {params.salvo && <div className="info-banner" role="status">Feriados atualizados.</div>}
    {params.erro && <div className="form-error" role="alert">Não foi possível salvar. Confira a data e o nome.</div>}
    {!canEdit && <p className="status-explainer">Só administradores incluem ou removem feriados.</p>}
    {canEdit && <form action={addHoliday} className="detail-card target-form mb-3"><CalendarOff size={16} /><input name="day" type="date" required aria-label="Data do feriado" /><input name="name" required maxLength={80} placeholder="Nome do feriado" aria-label="Nome do feriado" /><button className="button-primary" type="submit">Adicionar</button></form>}
    <ul className="action-list">{(data ?? []).map((row) => <li key={row.day} className="action-item"><div className="min-w-0"><strong>{formatDay(row.day)}</strong><small>{row.name}</small></div>{canEdit && <ConfirmAction action={removeHoliday} hidden={{ day: row.day }} label="Remover" warning="A loja deixa de ser avisada quando o vencimento cair neste dia." confirmLabel="Confirmo a remoção do feriado" />}</li>)}</ul>
  </div>;
}
