import { saveApprovalValidity } from "@/app/actions/flow";
import { AdminAlert, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSettingsForm, AdminRestoreDefaults } from "@/components/operator/admin-settings";
import { AdminSettingsHeading } from "@/components/operator/admin-settings-history";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { requireOperatorPermission } from "@/lib/operator/context";
import { todayInBrazil } from "@/lib/ui/labels";
import { addDays } from "@/lib/ui/dates";
import type { SettingsSearchParams } from "../settings-page-heading";

export default async function ApprovalValiditySettings({ searchParams }: { searchParams: SettingsSearchParams }) {
  const [{ client }, params] = await Promise.all([requireOperatorPermission("admin"), searchParams]);
  const { data, error } = await client.from("platform_settings").select("approval_valid_days").eq("singleton", true).maybeSingle();
  if (error || !data) throw new Error("Não foi possível carregar a validade das aprovações.");
  const days = data.approval_valid_days ?? 7;
  const today = todayInBrazil();
  return <AdminScreen width="readable">
    <AdminSettingsHeading section="validade" />
    {params.validade && <AdminAlert tone="success">Validade padrão salva.</AdminAlert>}
    {params.erro === "validade" && <AdminAlert tone="danger">Use um prazo entre 1 e 30 dias.</AdminAlert>}
    <AdminPanel title="Prazo para concluir a venda" description="A loja precisa concluir a venda até essa data. O analista ainda pode ajustar o prazo em cada decisão.">
      <AdminSettingsForm formKey="approval-validity" action={saveApprovalValidity} className="a2-form">
        <label className="a2-field">Validade padrão (dias)<input name="approval_valid_days" type="number" min={1} max={30} defaultValue={days} required /></label>
        <div className="a2-settings-impact"><strong>Exemplo</strong><span>Uma aprovação emitida hoje vencerá em {addDays(today, days)}.</span></div>
        <div className="a2-form-actions"><AdminSubmit>Salvar validade</AdminSubmit><AdminRestoreDefaults values={{ approval_valid_days: "7" }} /></div>
      </AdminSettingsForm>
    </AdminPanel>
  </AdminScreen>;
}
