import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { Save, Megaphone } from "lucide-react";
import { savePlatformNotice } from "@/app/actions/improvements";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

const clock = () => Date.now();

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const { data: settings, error: loadError } = await client.from("platform_settings").select("notice_text, notice_until").eq("singleton", true).maybeSingle();
  if (loadError || !settings) throw new Error("Não foi possível carregar as configurações.");
  const params = await searchParams;
  const expired = Boolean(settings.notice_until && new Date(settings.notice_until).getTime() < clock());
  const live = Boolean(settings.notice_text) && !expired;
  return <>
    <SettingsPageHeading section="avisos" />
    {params.aviso && <div className="info-banner" role="status">Aviso atualizado. Ele aparece no topo dos dois painéis.</div>}
    {params.erro === "aviso" && <div className="form-error" role="alert">Use até 300 caracteres e uma data válida para o prazo de exibição, ou deixe a data vazia.</div>}
    <div className="settings-section-body">
<section className="detail-card" id="aviso">
      <div className="form-panel-heading"><span className="form-step"><Megaphone size={15} /></span><div><h2>Aviso nos painéis</h2><p>Manutenção programada, feriado ou instabilidade do banco. Aparece no topo para lojas e operadores.</p></div></div>
      <SettingsForm formKey="savePlatformNotice" action={savePlatformNotice} className="decision-form">
        <div className="form-field"><label htmlFor="notice-text">Texto (vazio remove)</label><textarea id="notice-text" name="notice_text" rows={2} maxLength={300} defaultValue={settings?.notice_text ?? ""} placeholder="Ex.: Manutenção no sábado, das 22h às 23h. As análises seguem normalmente." /></div>
        <div className="form-field"><label htmlFor="notice-until">Mostrar até (opcional)</label><input id="notice-until" name="notice_until" type="date" defaultValue={settings?.notice_until ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(settings.notice_until)) : ""} /></div>
        <div><SettingsSubmitButton className="button-primary"><Save size={14} /> Salvar aviso</SettingsSubmitButton></div>
      </SettingsForm>
    </section>
    <section className="detail-card" aria-labelledby="notice-preview-title">
      <div className="gate-head"><h2 id="notice-preview-title">Como aparece</h2><span className={`notice-state${live ? " is-live" : ""}`}>{live ? "No ar" : expired ? "Expirado" : "Sem aviso"}</span></div>
      <div className="panel-mock" aria-hidden="true"><div className={`panel-mock-banner${live ? "" : " is-empty"}`}>{settings.notice_text || "Nenhum aviso: a faixa não aparece."}</div><div className="panel-mock-body"><i /><i /><i /></div></div>
      <p className="form-microcopy">{settings.notice_until ? `${expired ? "Saiu do ar em" : "Sai do ar em"} ${formatDateTime(settings.notice_until)}.` : "Sem data de término: fica até você remover o texto."} Lojas e operadores veem a mesma faixa.</p>
    </section>
    </div>
  </>;
}
