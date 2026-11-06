import { ReceiptText, Save } from "lucide-react";
import { saveBeneficiaryContact } from "@/app/actions/fees";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const { data: settings } = await client.from("platform_settings").select("beneficiary_legal_name, beneficiary_cnpj, support_phone, support_email").eq("singleton", true).maybeSingle();
  const params = await searchParams;
  return <>
    <SettingsPageHeading section="contato" />
    {params.contato && <div className="info-banner" role="status">Contato da CredMaisPay atualizado. Os carnês já mostram os novos dados.</div>}
    {params.erro === "contato" && <div className="form-error mb-4" role="alert">Confira o CNPJ (14 dígitos válidos) e o e-mail de atendimento.</div>}
    <div className="settings-section-body">
<section className="detail-card" id="carne">
      <div className="form-panel-heading"><span className="form-step"><ReceiptText size={15} /></span><div><h2>Contato no carnê</h2><p>Dados da CredMaisPay (administradora do crediário) impressos no carnê e no contrato do cliente. Campos vazios não aparecem.</p></div></div>
      <form action={saveBeneficiaryContact} className="decision-form">
        <div className="rates-grid">
          <div className="form-field"><label htmlFor="beneficiary_legal_name">Razão social</label><input id="beneficiary_legal_name" name="legal_name" maxLength={180} defaultValue={settings?.beneficiary_legal_name ?? ""} /></div>
          <div className="form-field"><label htmlFor="beneficiary_cnpj">CNPJ</label><input id="beneficiary_cnpj" name="cnpj" autoCapitalize="characters" maxLength={18} placeholder="00.000.000/0000-00" defaultValue={settings?.beneficiary_cnpj ?? ""} /></div>
          <div className="form-field"><label htmlFor="support_phone">Telefone de atendimento</label><input id="support_phone" name="phone" type="tel" maxLength={30} defaultValue={settings?.support_phone ?? ""} /></div>
          <div className="form-field"><label htmlFor="support_email">E-mail de atendimento</label><input id="support_email" name="email" type="email" maxLength={254} defaultValue={settings?.support_email ?? ""} /></div>
        </div>
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar contato</button></div>
      </form>
    </section>
    </div>
  </>;
}
