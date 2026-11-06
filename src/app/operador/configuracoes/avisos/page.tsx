import { Save, Megaphone } from "lucide-react";
import { savePlatformNotice } from "@/app/actions/improvements";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const { data: settings } = await client.from("platform_settings").select("notice_text, notice_until").eq("singleton", true).maybeSingle();
  const params = await searchParams;
  return <>
    <SettingsPageHeading section="avisos" />
    {params.aviso && <div className="info-banner" role="status">Aviso atualizado. Ele aparece no topo dos dois painéis.</div>}
    {params.erro === "aviso" && <div className="form-error" role="alert">O aviso pode ter até 300 caracteres.</div>}
    <div className="settings-section-body">
<section className="detail-card" id="aviso">
      <div className="form-panel-heading"><span className="form-step"><Megaphone size={15} /></span><div><h2>Aviso nos painéis</h2><p>Manutenção programada, feriado ou instabilidade do banco. Aparece no topo para lojas e operadores.</p></div></div>
      <form action={savePlatformNotice} className="decision-form">
        <div className="form-field"><label htmlFor="notice-text">Texto (vazio remove)</label><textarea id="notice-text" name="notice_text" rows={2} maxLength={300} defaultValue={settings?.notice_text ?? ""} placeholder="Ex.: Manutenção no sábado, das 22h às 23h. As análises seguem normalmente." /></div>
        <div className="form-field"><label htmlFor="notice-until">Mostrar até (opcional)</label><input id="notice-until" name="notice_until" type="date" defaultValue={settings?.notice_until ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(settings.notice_until)) : ""} /></div>
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar aviso</button></div>
      </form>
    </section>
    </div>
  </>;
}
