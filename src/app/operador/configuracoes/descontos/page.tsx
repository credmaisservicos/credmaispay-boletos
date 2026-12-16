import { saveAgreementMaxDiscount } from "@/app/actions/compliance";
import { AdminAlert, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSettingsForm, AdminImpactSubmit, AdminRestoreDefaults } from "@/components/operator/admin-settings";
import { AdminSettingsHeading } from "@/components/operator/admin-settings-history";
import { readPrivatePlatformSettings } from "@/lib/operator/private-settings";
import type { SettingsSearchParams } from "../settings-page-heading";
import { formatCents } from "@/lib/ui/labels";

export default async function AgreementDiscountSettings({ searchParams }: { searchParams: SettingsSearchParams }) {
  const [settings, params] = await Promise.all([readPrivatePlatformSettings("discounts"), searchParams]);
  const saved = Number(settings?.agreement_max_discount_bps ?? 10000);
  const percent = (saved / 100).toFixed(2).replace(".", ",");
  const discount = Math.round(2000 * saved / 10000);
  return <AdminScreen width="readable">
    <AdminSettingsHeading section="descontos" />
    {params.desconto && <AdminAlert tone="success">Desconto máximo salvo.</AdminAlert>}
    {params.erro === "desconto" && <AdminAlert tone="danger">Informe um percentual entre 0% e 100%, com até duas casas decimais.</AdminAlert>}
    <AdminPanel title="Limite de desconto em acordos" description="Aplica-se somente à multa e aos juros. A parcela original não recebe desconto; administradores continuam sem limite.">
      <AdminSettingsForm formKey="agreement-discount" action={saveAgreementMaxDiscount} className="a2-form">
        <label className="a2-field">Desconto máximo (%)<span className="a2-input-suffix"><input name="max_discount_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent} required /><b>%</b></span><small>100% permite perdoar toda a multa e os juros; 0% impede descontos.</small></label>
        <div className="a2-settings-impact"><strong>Exemplo com R$ 20,00 de multa e juros</strong><span>Desconto máximo: {formatCents(discount)} · cliente paga ao menos {formatCents(2000 - discount)}.</span></div>
        <div className="a2-form-actions"><AdminImpactSubmit fields={{ max_discount_percent: "Desconto máximo" }} impact="Esse limite controla quanto a equipe pode perdoar em acordos.">Salvar limite</AdminImpactSubmit><AdminRestoreDefaults values={{ max_discount_percent: "100,00" }} /></div>
      </AdminSettingsForm>
    </AdminPanel>
  </AdminScreen>;
}
