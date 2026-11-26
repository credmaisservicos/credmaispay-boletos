import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { Save, Clock3 } from "lucide-react";
import { saveServiceHours } from "@/app/actions/improvements";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";
import { RestoreDefaults } from "../settings-actions";
import { WeekPreview } from "../live-previews";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const { data: settings, error: loadError } = await client.from("platform_settings").select("hours_start, hours_end, hours_days").eq("singleton", true).maybeSingle();
  if (loadError || !settings) throw new Error("Não foi possível carregar as configurações.");
  const params = await searchParams;
  const start = settings.hours_start ?? 9, end = settings.hours_end ?? 18, open = (settings.hours_days ?? [1, 2, 3, 4, 5]) as number[];
  return <>
    <SettingsPageHeading section="atendimento" />
    {params.horario && <div className="info-banner" role="status">Horário de atendimento salvo.</div>}
    {params.erro === "horario" && <div className="form-error" role="alert">Confira o horário. O fim deve ser depois do início.</div>}
    <div className="settings-section-body">
<section className="detail-card" id="horario">
      <div className="form-panel-heading"><span className="form-step"><Clock3 size={15} /></span><div><h2>Atendimento e segurança</h2><p>Horário de análise (Brasília) mostrado na fila, e a exigência de 2FA para operadores.</p></div></div>
      <SettingsForm formKey="saveServiceHours" action={saveServiceHours} className="decision-form">
        <div className="settings-fields">
          <div className="form-field"><label htmlFor="hours-start">Início (hora)</label><input id="hours-start" name="hours_start" type="number" min={0} max={23} defaultValue={settings?.hours_start ?? 9} required /></div>
          <div className="form-field"><label htmlFor="hours-end">Fim (hora)</label><input id="hours-end" name="hours_end" type="number" min={1} max={24} defaultValue={settings?.hours_end ?? 18} required /></div>
        </div>
        <fieldset className="weekday-picker"><legend>Dias de atendimento</legend>{["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((label, index) => <label key={label}><input type="checkbox" name="hours_days" value={index} defaultChecked={((settings?.hours_days ?? [1, 2, 3, 4, 5]) as number[]).includes(index)} /> {label}</label>)}</fieldset>
        <div className="settings-form-actions"><SettingsSubmitButton className="button-primary"><Save size={14} /> Salvar horário</SettingsSubmitButton><RestoreDefaults values={{ hours_start: "9", hours_end: "18" }} /></div>
      </SettingsForm>
    </section>
    <div className="settings-visual-grid">
      <WeekPreview initial={{ start: String(start), end: String(end), days: open }} />
      <section className="detail-card gate-card" aria-labelledby="mfa-title">
        <div className="gate-head"><h2 id="mfa-title">Verificação em duas etapas</h2><span className="gate-state">Obrigatória</span></div>
        <p className="form-microcopy">Todo operador entra com senha e código. A ativação é solicitada antes de abrir o painel.</p>
        <ul className="mfa-methods">{["WhatsApp", "E-mail", "App autenticador"].map((method) => <li key={method}>{method}</li>)}</ul>
      </section>
    </div>
    </div>
  </>;
}
