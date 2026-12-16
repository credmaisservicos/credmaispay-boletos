import { Megaphone } from "lucide-react";
import { savePlatformNotice } from "@/app/actions/improvements";
import { AdminAlert, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { AdminPlatformNoticePreview } from "@/components/operator/admin-platform-notice-preview";
import { AdminSettingsForm } from "@/components/operator/admin-settings";
import { AdminSettingsHeading } from "@/components/operator/admin-settings-history";
import { requireOperatorPermission } from "@/lib/operator/context";
import type { SettingsSearchParams } from "../settings-page-heading";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const [{ data: settings, error }, params] = await Promise.all([
    client.from("platform_settings").select("notice_text, notice_until").eq("singleton", true).maybeSingle(),
    searchParams,
  ]);
  const until = settings?.notice_until ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(settings.notice_until)) : "";

  return <AdminScreen width="readable">
    <AdminSettingsHeading section="avisos" />
    {params.aviso && <AdminAlert tone="success">Aviso atualizado.</AdminAlert>}
    {params.erro === "aviso" && <AdminAlert tone="danger">Use até 300 caracteres e uma data válida, ou deixe o prazo vazio.</AdminAlert>}
    {error || !settings ? <AdminAlert tone="danger">Não foi possível carregar as configurações do aviso.</AdminAlert> : <div className="a2-platform-notice-layout">
      <AdminPanel title="Mensagem" description="Use para manutenções, feriados ou instabilidades. Deixe o texto vazio para remover o aviso.">
        <AdminSettingsForm action={savePlatformNotice} className="a2-platform-notice-form" id="platform-notice-form" formKey="platform-notice">
          <label className="a2-field">Texto<textarea name="notice_text" rows={4} maxLength={300} defaultValue={settings.notice_text ?? ""} placeholder="Ex.: Manutenção no sábado, das 22h às 23h. As análises seguem normalmente." /></label>
          <label className="a2-field">Mostrar até (opcional)<input name="notice_until" type="date" defaultValue={until} /></label>
          <p className="a2-helptext">O prazo é calculado no horário de Brasília.</p>
          <AdminSubmit><Megaphone size={14} aria-hidden="true" /> Salvar aviso</AdminSubmit>
        </AdminSettingsForm>
      </AdminPanel>
      <AdminPlatformNoticePreview initialText={settings.notice_text ?? ""} initialUntil={until} />
    </div>}
  </AdminScreen>;
}
