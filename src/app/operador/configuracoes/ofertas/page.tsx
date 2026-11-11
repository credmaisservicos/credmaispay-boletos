import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { Save, Handshake } from "lucide-react";
import { saveAgreementOfferRules } from "@/app/actions/ux-payments";
import { readPrivatePlatformSettings } from "@/lib/operator/private-settings";
import { formatCents } from "@/lib/ui/labels";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

const percent = (bps: number) => (bps / 100).toFixed(2).replace(".", ",");

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const settings = await readPrivatePlatformSettings("offers");
  const params = await searchParams;
  const on = settings?.agreement_offers_enabled ?? false;
  const minPart = Number(settings?.agreement_offer_min_part_cents ?? 5000);
  const options = Array.from({ length: Math.max(0, (settings?.agreement_offer_max_installments ?? 3) - 1) }, (_, index) => index + 2).filter((count) => Math.floor(30_000 / count) >= minPart).slice(0, 5);
  return <>
    <SettingsPageHeading section="ofertas" />
    {params.ofertas && <div className="info-banner" role="status">Regras das ofertas de acordo salvas.</div>}
    {params.erro === "ofertas" && <div className="form-error" role="alert">Use de 2 a 24 parcelas, parcela mínima de R$ 1,00 a R$ 100.000,00, atraso de 1 a 720 dias e desconto de 0% a 100%.</div>}
    <div className="settings-section-body">
<section className="detail-card" id="ofertas">
      <div className="form-panel-heading"><span className="form-step"><Handshake size={15} /></span><div><h2>Ofertas de acordo no app do cliente</h2><p>Regras fixas: o cliente com parcelas vencidas vê as opções e pede uma com um toque. O pedido cai em Cobrança do dia e uma pessoa do financeiro confirma; nada é aprovado sozinho.</p></div></div>
      <SettingsForm formKey="saveAgreementOfferRules" action={saveAgreementOfferRules} className="decision-form">
        <label className="cancel-confirm"><input type="checkbox" name="enabled" defaultChecked={settings?.agreement_offers_enabled ?? false} /> Mostrar ofertas de acordo no app</label>
        <div className="settings-fields">
          <div className="form-field"><label htmlFor="offer-max">Parcelas no máximo</label><input id="offer-max" name="max_installments" type="number" min={2} max={24} defaultValue={settings?.agreement_offer_max_installments ?? 3} required /></div>
          <div className="form-field"><label htmlFor="offer-min">Parcela mínima (R$)</label><input id="offer-min" name="min_part_reais" inputMode="decimal" defaultValue={(Number(settings?.agreement_offer_min_part_cents ?? 5000) / 100).toFixed(2).replace(".", ",")} required /></div>
          <div className="form-field"><label htmlFor="offer-days">Atraso máximo (dias)</label><input id="offer-days" name="max_overdue_days" type="number" min={1} max={720} defaultValue={settings?.agreement_offer_max_overdue_days ?? 90} required /></div>
          <div className="form-field"><label htmlFor="offer-discount">Desconto na multa e nos juros (%)</label><div className="percent-input"><input id="offer-discount" name="discount_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings?.agreement_offer_discount_bps ?? 0)} required /><span>%</span></div></div>
        </div>
        <small className="form-microcopy">Sem juros novos: o total é o valor das parcelas vencidas + multa e juros até hoje − o desconto (limitado ao desconto máximo em acordos). Primeiro vencimento em 7 dias, sem entrada.</small>
        <div><SettingsSubmitButton className="button-primary"><Save size={14} /> Salvar ofertas</SettingsSubmitButton></div>
      </SettingsForm>
    </section>
    <section className="detail-card offer-band" aria-labelledby="offer-preview-title">
      <div><h2 id="offer-preview-title">Como o cliente vê</h2><p className="form-microcopy">Exemplo com {formatCents(30_000)} vencidos, já com multa e juros. Só aparecem as opções com parcela de pelo menos {formatCents(minPart)}.</p></div>
      <figure className="phone-preview" aria-label="Prévia das ofertas no app do cliente"><div className="phone-screen"><span className="phone-notch" aria-hidden="true" /><small className="phone-app">CredMaisPay</small><p className="phone-hello">Regularize sua conta</p>
        {!on ? <div className="phone-notice is-empty"><strong>Ofertas desligadas</strong><span>O cliente não vê opções de acordo no app.</span></div>
          : <>{[1, ...options].map((count) => <div key={count} className="offer-option"><strong>{count === 1 ? "À vista" : `${count}x`}</strong><span>{formatCents(Math.ceil(30_000 / count))}{count > 1 ? " por mês" : ""}</span></div>)}<small className="phone-app">Uma pessoa do financeiro confirma o pedido</small></>}
      </div></figure>
    </section>
    </div>
  </>;
}
