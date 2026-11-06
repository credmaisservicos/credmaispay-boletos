import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { Save, Clock3 } from "lucide-react";
import { saveServiceHours } from "@/app/actions/improvements";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const { data: settings, error: loadError } = await client.from("platform_settings").select("hours_start, hours_end, hours_days, require_operator_mfa").eq("singleton", true).maybeSingle();
  if (loadError || !settings) throw new Error("Não foi possível carregar as configurações.");
  const params = await searchParams;
  return <>
    <SettingsPageHeading section="atendimento" />
    {params.horario && <div className="info-banner" role="status">Horário de atendimento e regra de 2FA salvos.</div>}
    {params.erro === "horario" && <div className="form-error" role="alert">Confira o horário (fim depois do início). Para exigir 2FA de todos, ative a 2FA na sua conta e entre com ela antes.</div>}
    <div className="settings-section-body">
<section className="detail-card" id="horario">
      <div className="form-panel-heading"><span className="form-step"><Clock3 size={15} /></span><div><h2>Atendimento e segurança</h2><p>Horário de análise (Brasília) mostrado na fila, e a exigência de 2FA para operadores.</p></div></div>
      <SettingsForm formKey="saveServiceHours" action={saveServiceHours} className="decision-form">
        <div className="settings-fields">
          <div className="form-field"><label htmlFor="hours-start">Início (hora)</label><input id="hours-start" name="hours_start" type="number" min={0} max={23} defaultValue={settings?.hours_start ?? 9} required /></div>
          <div className="form-field"><label htmlFor="hours-end">Fim (hora)</label><input id="hours-end" name="hours_end" type="number" min={1} max={24} defaultValue={settings?.hours_end ?? 18} required /></div>
        </div>
        <fieldset className="weekday-picker"><legend>Dias de atendimento</legend>{["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((label, index) => <label key={label}><input type="checkbox" name="hours_days" value={index} defaultChecked={((settings?.hours_days ?? [1, 2, 3, 4, 5]) as number[]).includes(index)} /> {label}</label>)}</fieldset>
        <label className="checklist-item"><input type="checkbox" name="require_mfa" value="1" defaultChecked={Boolean(settings?.require_operator_mfa)} /> Exigir verificação em duas etapas de todos os operadores (quem não tiver fica bloqueado até ativar)</label>
        <div><SettingsSubmitButton className="button-primary"><Save size={14} /> Salvar atendimento e segurança</SettingsSubmitButton></div>
      </SettingsForm>
    </section>
    </div>
  </>;
}
