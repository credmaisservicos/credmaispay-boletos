import { SettingsForm } from "@/components/operator/settings-form";
import { Percent, Save } from "lucide-react";
import { saveAgreementMaxDiscount } from "@/app/actions/compliance";
import { readPrivatePlatformSettings } from "@/lib/operator/private-settings";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";
import { ImpactSubmit, RestoreDefaults } from "../settings-actions";
import { DiscountPreview } from "../live-previews";

const percent = (bps: number) => (bps / 100).toFixed(2).replace(".", ",");

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const settings = await readPrivatePlatformSettings("discounts");
  const params = await searchParams;
  return <>
    <SettingsPageHeading section="descontos" />
    {params.desconto && <div className="info-banner" role="status">Desconto máximo em acordos salvo.</div>}
    {params.erro === "desconto" && <div className="form-error" role="alert">Informe um percentual entre 0% e 100%, com até duas casas decimais.</div>}
    <div className="settings-section-body">
<section className="detail-card" id="desconto">
      <div className="form-panel-heading"><span className="form-step"><Percent size={15} /></span><div><h2>Desconto máximo em acordos (sobre juros e multa)</h2><p>Limite para analistas e financeiro ao criar acordos e propostas. Administradores não têm limite.</p></div></div>
      <SettingsForm formKey="saveAgreementMaxDiscount" action={saveAgreementMaxDiscount} className="decision-form">
        <div className="form-field"><label htmlFor="max-discount">Desconto máximo (%)</label><div className="percent-input"><input id="max-discount" name="max_discount_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings?.agreement_max_discount_bps ?? 10000)} required aria-describedby="max-discount-help" /><span>%</span></div><small className="form-microcopy" id="max-discount-help">100% = pode perdoar toda a multa e os juros; 0% = sem desconto.</small></div>
        <div className="settings-form-actions"><ImpactSubmit className="button-primary" impact="O limite define quanto de multa e juros a equipe pode perdoar em acordos. Administradores continuam sem limite." fields={{ max_discount_percent: "Desconto máximo (%)" }}><Save size={14} /> Salvar desconto máximo</ImpactSubmit><RestoreDefaults values={{ max_discount_percent: "100,00" }} /></div>
      </SettingsForm>
    </section>
    <DiscountPreview initial={percent(settings?.agreement_max_discount_bps ?? 10000)} />
    </div>
  </>;
}
