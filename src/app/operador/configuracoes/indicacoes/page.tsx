import Link from "next/link";
import { saveReferralSettings } from "@/app/actions/referrals";
import { AdminAlert, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSettingsForm, AdminImpactSubmit } from "@/components/operator/admin-settings";
import { AdminSettingsHeading } from "@/components/operator/admin-settings-history";
import { requireOperatorPermission } from "@/lib/operator/context";
import type { SettingsSearchParams } from "../settings-page-heading";

export default async function ReferralSettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const [{ data: settings, error }, params] = await Promise.all([
    client.from("platform_settings").select("referral_enabled, referral_benefit_text").eq("singleton", true).maybeSingle(),
    searchParams,
  ]);
  return <AdminScreen width="readable">
    <AdminSettingsHeading section="indicacoes" />
    {params.indicacao === "salvo" && <AdminAlert tone="success">Indique e ganhe salvo.</AdminAlert>}
    {params.indicacao === "erro" && <AdminAlert tone="danger">Para ligar, informe um benefício de 3 a 160 caracteres.</AdminAlert>}
    {error || !settings ? <AdminAlert tone="danger">Não foi possível carregar as indicações.</AdminAlert> : <div className="a2-settings-columns">
      <AdminPanel title="Indique e ganhe" description="O cliente compartilha no aplicativo o link da ficha de uma loja parceira. A indicação vale após a primeira compra.">
        <AdminSettingsForm formKey="referral-settings" action={saveReferralSettings} className="a2-form">
          <label className="a2-check-row"><input type="checkbox" name="referral_enabled" defaultChecked={Boolean(settings.referral_enabled)} /><span><strong>Exibir no app do cliente</strong><small>As indicações novas poderão ser feitas enquanto essa opção estiver ligada.</small></span></label>
          <label className="a2-field">Benefício para quem indica<input name="referral_benefit_text" maxLength={160} minLength={3} defaultValue={settings.referral_benefit_text ?? ""} placeholder="Ex.: R$ 20 de desconto na próxima parcela" /><small>O benefício é concedido fora do sistema e registrado pela equipe em <Link href="/operador/indicacoes">Indicações</Link>.</small></label>
          <AdminImpactSubmit fields={{ referral_enabled: "Indicações", referral_benefit_text: "Benefício" }} impact="Essa mensagem será exibida no app do cliente e deve corresponder ao benefício oferecido.">Salvar configuração</AdminImpactSubmit>
        </AdminSettingsForm>
      </AdminPanel>
      <AdminPanel title="Prévia no app" description="Texto atual salvo nas configurações.">
        <div className="a2-referral-preview"><span className="a2-eyebrow">CredCompras · Indique e ganhe</span><strong>{settings.referral_enabled ? settings.referral_benefit_text || "Benefício ainda não definido" : "Indicações desativadas"}</strong><p>{settings.referral_enabled ? "Compartilhe o link da loja com alguém. O benefício é liberado após a primeira compra." : "O cliente não verá a opção de indicar no app."}</p></div>
      </AdminPanel>
    </div>}
  </AdminScreen>;
}
