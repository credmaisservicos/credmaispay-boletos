import { saveAgreementOfferRules } from "@/app/actions/ux-payments";
import { AdminAlert, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminImpactSubmit, AdminRestoreDefaults, AdminSettingsForm } from "@/components/operator/admin-settings";
import { AdminSettingsHeading } from "@/components/operator/admin-settings-history";
import { readPrivatePlatformSettings } from "@/lib/operator/private-settings";
import type { SettingsSearchParams } from "../settings-page-heading";

const percent = (bps: number) => (bps / 100).toFixed(2).replace(".", ",");

export default async function AgreementOffersSettings({ searchParams }: { searchParams: SettingsSearchParams }) {
  const [settings, params] = await Promise.all([readPrivatePlatformSettings("offers"), searchParams]);
  const minPart = (Number(settings?.agreement_offer_min_part_cents ?? 5000) / 100).toFixed(2).replace(".", ",");
  const discount = percent(settings?.agreement_offer_discount_bps ?? 0);
  return <AdminScreen width="readable">
    <AdminSettingsHeading section="ofertas" />
    {params.ofertas && <AdminAlert tone="success">Regras das ofertas salvas.</AdminAlert>}
    {params.erro === "ofertas" && <AdminAlert tone="danger">Confira os limites de parcelas, valor mínimo, atraso e desconto.</AdminAlert>}
    <AdminPanel title="Acordos no app do cliente" description="Clientes com parcelas vencidas podem enviar um pedido de acordo. O financeiro confirma cada pedido; nada é aprovado automaticamente.">
      <AdminSettingsForm formKey="agreement-offers" action={saveAgreementOfferRules} className="a2-form">
        <label className="a2-check-row"><input type="checkbox" name="enabled" defaultChecked={settings?.agreement_offers_enabled ?? false} /><span><strong>Mostrar ofertas no app</strong><small>O cliente poderá pedir uma das opções disponíveis para a dívida.</small></span></label>
        <div className="a2-rate-fields">
          <label className="a2-field">Parcelas máximas<input name="max_installments" type="number" min={2} max={24} defaultValue={settings?.agreement_offer_max_installments ?? 3} required /></label>
          <label className="a2-field">Parcela mínima (R$)<input name="min_part_reais" inputMode="decimal" defaultValue={minPart} required /></label>
          <label className="a2-field">Atraso máximo (dias)<input name="max_overdue_days" type="number" min={1} max={720} defaultValue={settings?.agreement_offer_max_overdue_days ?? 90} required /></label>
          <label className="a2-field">Desconto em multa e juros (%)<span className="a2-input-suffix"><input name="discount_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={discount} required /><b>%</b></span></label>
        </div>
        <div className="a2-settings-impact"><strong>Como o acordo é calculado</strong><span>Saldo vencido + multa e juros até hoje − desconto, limitado ao teto de descontos. Sem juros novos; primeiro vencimento em 7 dias e sem entrada.</span></div>
        <div className="a2-form-actions"><AdminImpactSubmit fields={{ enabled: "Ofertas no app", max_installments: "Parcelas máximas", min_part_reais: "Parcela mínima", max_overdue_days: "Atraso máximo", discount_percent: "Desconto" }} impact="As ofertas mudam o valor negociado com o cliente. O financeiro ainda confirma cada pedido.">Salvar ofertas</AdminImpactSubmit><AdminRestoreDefaults values={{ enabled: false, max_installments: "3", min_part_reais: "50,00", max_overdue_days: "90", discount_percent: "0,00" }} /></div>
      </AdminSettingsForm>
    </AdminPanel>
  </AdminScreen>;
}
