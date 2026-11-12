import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { AdminManagementHistory, type AdminHistoryEntry } from "@/components/operator/admin-management-history";
import { editHoliday } from "@/app/actions/admin-management";
import { ActionMenu } from "@/components/action-menu";
import { CalendarOff } from "lucide-react";
import { addHoliday, removeHoliday } from "@/app/actions/wave2";
import { ConfirmAction } from "@/components/confirm-action";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatDay, todayInBrazil } from "@/lib/ui/labels";
import { History } from "lucide-react";
import { shortChangeDate } from "@/lib/operator/settings-history";
import { HolidayCalendar } from "../live-previews";

/** Holidays: the store is warned when the first due date falls on one (or on a weekend). */
export default async function HolidaysPage({ searchParams }: { searchParams: Promise<{ salvo?: string; erro?: string }> }) {
  const { client, membership } = await requireOperator();
  const canEdit = operatorCan(membership.operator_role ?? "admin", "admin");
  const params = await searchParams;
  const { data, error: loadError } = await client.from("holidays").select("day, name").gte("day", todayInBrazil(-30)).order("day").limit(200);
  const { data: history } = await client.from("admin_management_history").select("id, entity_id, operation, reason, before_data, after_data, actor_id, created_at").eq("entity", "holiday").order("created_at", { ascending: false }).limit(100);
  if (loadError) throw new Error("Não foi possível carregar os feriados.");
  const team = canEdit ? (await client.rpc("operator_team")).data as { user_id: string; email: string }[] | null : null;
  const lastChange = (history ?? [])[0];
  const lastActor = team?.find((row) => row.user_id === lastChange?.actor_id)?.email;
  // Current month and the next two, so the calendar shows what the stores will be warned about.
  const today = todayInBrazil();
  const calendarMonths = [0, 1, 2].map((offset) => { const date = new Date(`${today.slice(0, 7)}-01T12:00:00Z`); date.setUTCMonth(date.getUTCMonth() + offset); return date.toISOString().slice(0, 7); });
  return <div className="settings-holidays">
    <div className="page-heading settings-page-heading"><div><h1>Feriados</h1><p>Usados para avisar a loja quando o 1º vencimento cai em feriado ou fim de semana. Inclua os feriados municipais das cidades das lojas.</p></div>{lastChange && <div className="settings-last-change"><span><History size={14} aria-hidden="true" /> Última mudança{lastActor ? ` por ${lastActor}` : ""} em {shortChangeDate(lastChange.created_at)}</span></div>}</div>
    {params.salvo && <div className="info-banner" role="status">Feriados atualizados.</div>}
    {params.erro && <div className="form-error" role="alert">Não foi possível salvar. Confira a data e o nome.</div>}
    {!canEdit && <p className="status-explainer">Só administradores incluem ou removem feriados.</p>}
    {canEdit && <SettingsForm formKey="addHoliday" action={addHoliday} className="detail-card settings-holiday-form mb-3">
      <div className="form-field"><label htmlFor="holiday-day">Data do feriado</label><input id="holiday-day" name="day" type="date" required /></div>
      <div className="form-field"><label htmlFor="holiday-name">Nome do feriado</label><input id="holiday-name" name="name" required minLength={2} maxLength={80} placeholder="Ex.: aniversário da cidade" /></div>
      <SettingsSubmitButton className="button-primary" pendingLabel="Adicionando…"><CalendarOff size={16} aria-hidden="true" />Adicionar feriado</SettingsSubmitButton>
    </SettingsForm>}
    <HolidayCalendar months={calendarMonths} holidays={data ?? []} />
    {(() => {
      const months = (data ?? []).filter((row) => row.day >= todayInBrazil()).reduce((map, row) => map.set(row.day.slice(0, 7), [...(map.get(row.day.slice(0, 7)) ?? []), row]), new Map<string, { day: string; name: string }[]>());
      return <section className="detail-card mb-3" aria-labelledby="holiday-months-title"><h2 id="holiday-months-title">Próximos feriados</h2>
        {months.size === 0 ? <p className="status-explainer">Nenhum feriado futuro cadastrado. Inclua os nacionais e os municipais das cidades das lojas.</p>
          : <div className="holiday-months">{[...months].map(([month, rows]) => <div key={month} className="holiday-month"><strong>{new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`))}</strong>
            <ul>{rows.map((row) => { const weekday = new Date(`${row.day}T12:00:00Z`).getUTCDay(); return <li key={row.day} className={weekday === 0 || weekday === 6 ? "is-weekend" : undefined}><b>{row.day.slice(8)}</b><span>{row.name}<small>{["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][weekday]}</small></span></li>; })}</ul>
          </div>)}</div>}
      </section>;
    })()}
    {(data ?? []).length === 0 ? <p className="status-explainer">Nenhum feriado cadastrado neste período.</p> : <ul className="action-list">{(data ?? []).map((row) => <li key={row.day} className="action-item"><div className="min-w-0"><strong>{formatDay(row.day)}</strong><small>{row.name}</small></div>{canEdit && <ActionMenu title={row.name}><details><summary className="disclosure-button">Editar feriado</summary><form action={editHoliday} className="boleto-form"><input type="hidden" name="original_day" value={row.day} /><label>Data<input name="day" type="date" defaultValue={row.day} required /></label><label>Nome<input name="name" defaultValue={row.name} required minLength={2} maxLength={80} /></label><SettingsSubmitButton className="button-primary">Salvar feriado</SettingsSubmitButton></form></details><ConfirmAction action={removeHoliday} hidden={{ day: row.day }} label="Remover" warning="A loja deixa de ser avisada quando o vencimento cair neste dia." confirmLabel="Confirmo a remoção do feriado" /></ActionMenu>}</li>)}</ul>}
    <AdminManagementHistory entries={(history ?? []) as AdminHistoryEntry[]} />
  </div>;
}
