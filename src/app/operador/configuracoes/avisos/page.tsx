import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { OperatorRelatedNav } from "@/components/operator/related-nav";
import { Save, Megaphone } from "lucide-react";
import { savePlatformNotice } from "@/app/actions/improvements";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";
import { NoticePreview } from "../live-previews";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client, membership } = await requireOperatorPermission("admin");
  const { data: settings, error: loadError } = await client.from("platform_settings").select("notice_text, notice_until").eq("singleton", true).maybeSingle();
  if (loadError || !settings) throw new Error("Não foi possível carregar as configurações.");
  const params = await searchParams;
  const until = settings.notice_until ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(settings.notice_until)) : "";
  return <>
    <SettingsPageHeading section="avisos" />
    <OperatorRelatedNav current="avisos" role={membership.operator_role} />
    {params.aviso && <div className="info-banner" role="status">Aviso atualizado. Ele aparece no topo dos dois painéis.</div>}
    {params.erro === "aviso" && <div className="form-error" role="alert">Use até 300 caracteres e uma data válida para o prazo de exibição, ou deixe a data vazia.</div>}
    <div className="settings-section-body">
<section className="detail-card" id="aviso">
      <div className="form-panel-heading"><span className="form-step"><Megaphone size={15} /></span><div><h2>Aviso nos painéis</h2><p>Manutenção programada, feriado ou instabilidade do banco. Aparece no topo para lojas e operadores.</p></div></div>
      <SettingsForm formKey="savePlatformNotice" action={savePlatformNotice} className="decision-form">
        <div className="form-field"><label htmlFor="notice-text">Texto (vazio remove)</label><textarea id="notice-text" name="notice_text" rows={2} maxLength={300} defaultValue={settings?.notice_text ?? ""} placeholder="Ex.: Manutenção no sábado, das 22h às 23h. As análises seguem normalmente." /></div>
        <div className="form-field"><label htmlFor="notice-until">Mostrar até (opcional)</label><input id="notice-until" name="notice_until" type="date" defaultValue={until} /></div>
        <div><SettingsSubmitButton className="button-primary"><Save size={14} /> Salvar aviso</SettingsSubmitButton></div>
      </SettingsForm>
    </section>
    <NoticePreview initialText={settings.notice_text ?? ""} initialUntil={until} />
    </div>
  </>;
}
