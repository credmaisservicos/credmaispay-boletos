import { saveServiceHours } from "@/app/actions/improvements";
import { AdminAlert, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSettingsForm } from "@/components/operator/admin-settings";
import { AdminSettingsHeading } from "@/components/operator/admin-settings-history";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { requireOperatorPermission } from "@/lib/operator/context";
import type { SettingsSearchParams } from "../settings-page-heading";

const DAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

export default async function ServiceHoursSettings({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const [{ data, error }, params] = await Promise.all([
    client.from("platform_settings").select("hours_start, hours_end, hours_days").eq("singleton", true).maybeSingle(),
    searchParams,
  ]);
  if (error || !data) throw new Error("Não foi possível carregar o horário de atendimento.");
  const start = data.hours_start ?? 9, end = data.hours_end ?? 18, days = (data.hours_days ?? [1, 2, 3, 4, 5]) as number[];
  return <AdminScreen width="readable">
    <AdminSettingsHeading section="atendimento" />
    {params.horario && <AdminAlert tone="success">Horário salvo.</AdminAlert>}
    {params.erro === "horario" && <AdminAlert tone="danger">Confira os horários. O fim precisa ser depois do início.</AdminAlert>}
    <AdminPanel title="Horário de atendimento" description="O horário de Brasília aparece na fila para orientar a equipe e as lojas.">
      <AdminSettingsForm formKey="service-hours" action={saveServiceHours} className="a2-form">
        <div className="a2-rate-fields"><label className="a2-field">Início<input name="hours_start" type="number" min={0} max={23} defaultValue={start} required /></label><label className="a2-field">Fim<input name="hours_end" type="number" min={1} max={24} defaultValue={end} required /></label></div>
        <fieldset className="a2-segment-limits"><legend>Dias de atendimento</legend><div className="a2-weekdays">{DAYS.map((day, index) => <label key={day}><input type="checkbox" name="hours_days" value={index} defaultChecked={days.includes(index)} />{day}</label>)}</div></fieldset>
        <div className="a2-settings-impact"><strong>Resumo atual</strong><span>{days.map((day) => DAYS[day]).join(", ") || "Nenhum dia"} · {String(start).padStart(2, "0")}:00 às {String(end).padStart(2, "0")}:00 · horário de Brasília.</span></div>
        <AdminSubmit>Salvar horário</AdminSubmit>
      </AdminSettingsForm>
    </AdminPanel>
    <AdminPanel title="Verificação em duas etapas" description="A autenticação em duas etapas é obrigatória para operadores. A ativação é solicitada antes de abrir o painel.">
      <p className="a2-settings-impact">Canal atual: WhatsApp.</p>
    </AdminPanel>
  </AdminScreen>;
}
