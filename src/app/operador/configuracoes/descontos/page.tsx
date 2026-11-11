import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { Percent, Save } from "lucide-react";
import { saveAgreementMaxDiscount } from "@/app/actions/compliance";
import { readPrivatePlatformSettings } from "@/lib/operator/private-settings";
import { SegmentBar } from "@/components/charts";
import { formatCents } from "@/lib/ui/labels";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

const percent = (bps: number) => (bps / 100).toFixed(2).replace(".", ",");

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const settings = await readPrivatePlatformSettings("discounts");
  const params = await searchParams;
  const bps = settings?.agreement_max_discount_bps ?? 10000;
  return <>
    <SettingsPageHeading section="descontos" />
    {params.desconto && <div className="info-banner" role="status">Desconto máximo em acordos salvo.</div>}
    {params.erro === "desconto" && <div className="form-error" role="alert">Informe um percentual entre 0% e 100%, com até duas casas decimais.</div>}
    <div className="settings-section-body">
<section className="detail-card" id="desconto">
      <div className="form-panel-heading"><span className="form-step"><Percent size={15} /></span><div><h2>Desconto máximo em acordos (sobre juros e multa)</h2><p>Limite para analistas e financeiro ao criar acordos e propostas. Administradores não têm limite.</p></div></div>
      <SettingsForm formKey="saveAgreementMaxDiscount" action={saveAgreementMaxDiscount} className="decision-form">
        <div className="form-field"><label htmlFor="max-discount">Desconto máximo (%)</label><div className="percent-input"><input id="max-discount" name="max_discount_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings?.agreement_max_discount_bps ?? 10000)} required aria-describedby="max-discount-help" /><span>%</span></div><small className="form-microcopy" id="max-discount-help">100% = pode perdoar toda a multa e os juros; 0% = sem desconto.</small></div>
        <div><SettingsSubmitButton className="button-primary"><Save size={14} /> Salvar desconto máximo</SettingsSubmitButton></div>
      </SettingsForm>
    </section>
    <section className="detail-card"><SegmentBar title="Em R$ 20,00 de multa e juros" caption="A parcela em si nunca tem desconto. Administradores não têm limite." parts={[
      { label: "Equipe pode descontar", value: bps, display: formatCents(Math.round(2000 * bps / 10000)), detail: `${percent(bps)}%`, color: "var(--chart-2)" },
      { label: "Cliente paga no mínimo", value: 10000 - bps, display: formatCents(2000 - Math.round(2000 * bps / 10000)), detail: `${percent(10000 - bps)}%`, color: "var(--chart-4)" },
    ]} /></section>
    </div>
  </>;
}
