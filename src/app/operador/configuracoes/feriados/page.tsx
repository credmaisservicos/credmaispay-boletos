import { addHoliday, removeHoliday } from "@/app/actions/wave2";
import { editHoliday } from "@/app/actions/admin-management";
import { AdminSettingsForm } from "@/components/operator/admin-settings";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { AdminAlert, AdminBadge, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { AdminManagementHistory } from "@/components/operator/admin-holiday-history";
import { AdminConfirmFormButton } from "@/components/operator/admin-settings-history-controls";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatDay, todayInBrazil } from "@/lib/ui/labels";
import { shortChangeDate } from "@/lib/operator/settings-history";
import { SettingsScreenHead } from "@/components/op/settings-proto";

export default async function HolidaysPage({ searchParams }: { searchParams: Promise<{ salvo?: string; erro?: string }> }) {
  const { client, membership, user } = await requireOperator();
  const canEdit = operatorCan(membership.operator_role, "admin");
  const [params, { data, error }, { data: history }] = await Promise.all([
    searchParams,
    client.from("holidays").select("day, name").gte("day", todayInBrazil(-30)).order("day").limit(200),
    client.from("admin_management_history").select("id, entity_id, operation, reason, before_data, after_data, actor_id, created_at").eq("entity", "holiday").order("created_at", { ascending: false }).limit(100),
  ]);
  if (error) throw new Error("Não foi possível carregar os feriados.");
  const last = history?.[0];
  const days = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  const holidays = data ?? [];
  const future = holidays.filter((row) => row.day >= todayInBrazil());
  return <AdminScreen>
    <SettingsScreenHead eyebrow="Configurações" title="Feriados" description="Dias em que vencimentos e envios automáticos são empurrados para o próximo dia útil." actions={last ? <AdminBadge>Atualizado {shortChangeDate(last.created_at)}</AdminBadge> : undefined} />
    {params.salvo && <AdminAlert tone="success">Feriados atualizados.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">Não foi possível salvar. Confira a data e o nome.</AdminAlert>}
    {!canEdit && <AdminAlert tone="info">Somente administradores podem incluir, editar ou remover feriados.</AdminAlert>}
    {canEdit && <AdminPanel className="card" title="Adicionar feriado" description="Inclua feriados municipais das cidades atendidas pelas lojas.">
      <AdminSettingsForm formKey="add-holiday" action={addHoliday} className="a2-form a2-holiday-form"><label className="a2-field">Data<input name="day" type="date" required /></label><label className="a2-field">Nome<input name="name" required minLength={2} maxLength={80} placeholder="Ex.: aniversário da cidade" /></label><AdminSubmit>Adicionar feriado</AdminSubmit></AdminSettingsForm>
    </AdminPanel>}
    <AdminPanel className="card" title="Próximas datas" description={`${future.length} feriado(s) futuro(s) cadastrado(s). Datas passadas permanecem visíveis por 30 dias.`}>
      {!holidays.length ? <p className="a2-empty">Nenhum feriado cadastrado neste período. Adicione os feriados relevantes para as cidades das lojas.</p> : <AdminTable label="Feriados cadastrados"><thead><tr><th>Data</th><th>Dia da semana</th><th>Nome</th><th>Gerenciar</th></tr></thead><tbody>{holidays.map((row) => { const weekday = new Date(`${row.day}T12:00:00Z`).getUTCDay(); return <tr key={row.day}><td>{formatDay(row.day)}</td><td>{days[weekday]}{weekday === 0 || weekday === 6 ? <AdminBadge tone="warning">Fim de semana</AdminBadge> : null}</td><td>{row.name}</td><td>{canEdit ? <div className="a2-holiday-actions">
        <details><summary className="a2-button is-secondary">Editar</summary><AdminSettingsForm formKey={`edit-holiday-${row.day}`} action={editHoliday} className="a2-holiday-edit"><input type="hidden" name="original_day" value={row.day} /><label className="a2-field">Data<input name="day" type="date" defaultValue={row.day} required /></label><label className="a2-field">Nome<input name="name" defaultValue={row.name} required minLength={2} maxLength={80} /></label><AdminSubmit>Salvar</AdminSubmit></AdminSettingsForm></details>
        <form action={removeHoliday}><input type="hidden" name="day" value={row.day} /><label className="a2-holiday-confirm"><input type="checkbox" required /> Confirmo</label><AdminConfirmFormButton confirmation={`Remover o feriado ${row.name} em ${formatDay(row.day)}? A loja deixará de receber o aviso.`}>Remover</AdminConfirmFormButton></form>
      </div> : "—"}</td></tr>; })}</tbody></AdminTable>}
    </AdminPanel>
    <AdminManagementHistory entries={(history ?? []).map((entry) => ({ ...entry, actor_id: entry.actor_id === user.id ? "Você" : entry.actor_id }))} />
  </AdminScreen>;
}
