import { formatCnpj } from "@/lib/validation/cnpj";
import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { ReceiptText, Save } from "lucide-react";
import { saveBeneficiaryContact } from "@/app/actions/fees";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const { data: settings, error: loadError } = await client.from("platform_settings").select("beneficiary_legal_name, beneficiary_cnpj, support_phone, support_email, beneficiary_address").eq("singleton", true).maybeSingle();
  if (loadError || !settings) throw new Error("Não foi possível carregar as configurações.");
  const params = await searchParams;
  return <>
    <SettingsPageHeading section="contato" />
    {params.contato && <div className="info-banner" role="status">Contato da CredMaisPay atualizado. Os carnês já mostram os novos dados.</div>}
    {params.erro === "contato" && <div className="form-error mb-4" role="alert">Confira o CNPJ (14 dígitos válidos) e o e-mail de atendimento.</div>}
    {(!settings.beneficiary_legal_name || !settings.beneficiary_cnpj || !settings.support_phone || !settings.support_email) && <div className="info-banner" role="status">O cadastro da administradora está incompleto. Preencha os dados oficiais da empresa e os canais de atendimento antes de emitir novos documentos. Contratos já aceitos preservam a identificação original.</div>}
    <div className="settings-section-body">
<section className="detail-card" id="carne">
      <div className="form-panel-heading"><span className="form-step"><ReceiptText size={15} /></span><div><h2>Contato no carnê</h2><p>Dados da CredMaisPay (administradora do crediário) impressos no carnê e no contrato do cliente. Campos vazios não aparecem.</p></div></div>
      <SettingsForm formKey="saveBeneficiaryContact" action={saveBeneficiaryContact} className="decision-form">
        <div className="rates-grid">
          <div className="form-field"><label htmlFor="beneficiary_legal_name">Razão social</label><input id="beneficiary_legal_name" name="legal_name" maxLength={180} defaultValue={settings?.beneficiary_legal_name ?? ""} /></div>
          <div className="form-field"><label htmlFor="beneficiary_cnpj">CNPJ</label><input id="beneficiary_cnpj" name="cnpj" autoCapitalize="characters" maxLength={18} placeholder="00.000.000/0000-00" defaultValue={settings?.beneficiary_cnpj ? formatCnpj(settings.beneficiary_cnpj) : ""} /></div>
          <div className="form-field"><label htmlFor="support_phone">Telefone de atendimento</label><input id="support_phone" name="phone" type="tel" maxLength={30} defaultValue={settings?.support_phone ?? ""} /></div>
          <div className="form-field"><label htmlFor="support_email">E-mail de atendimento</label><input id="support_email" name="email" type="email" autoCapitalize="none" spellCheck={false} autoComplete="email" maxLength={254} defaultValue={settings?.support_email ?? ""} /></div>
          <div className="form-field form-field-wide"><label htmlFor="beneficiary_address">Endereço</label><input id="beneficiary_address" name="address" maxLength={300} placeholder="Rua, número, bairro, cidade/UF, CEP" defaultValue={settings?.beneficiary_address ?? ""} /></div>
        </div>
        <div><SettingsSubmitButton className="button-primary"><Save size={14} /> Salvar contato</SettingsSubmitButton></div>
      </SettingsForm>
    </section>
    <section className="detail-card" aria-labelledby="carne-preview-title"><h2 id="carne-preview-title">Como sai no carnê</h2>
      <figure className="carne-mock" aria-label="Prévia do rodapé do carnê">
        <div className="carne-mock-head"><b>CredMaisPay</b><span>Parcela 1 de 10 · vence 10/12</span></div>
        <dl>
          {([["Administradora", settings.beneficiary_legal_name], ["CNPJ", settings.beneficiary_cnpj ? formatCnpj(settings.beneficiary_cnpj) : null], ["Telefone", settings.support_phone], ["E-mail", settings.support_email], ["Endereço", settings.beneficiary_address]] as [string, string | null][]).map(([label, value]) => <div key={label} className={value ? undefined : "is-missing"}><dt>{label}</dt><dd>{value || "Não aparece (vazio)"}</dd></div>)}
        </dl>
        <div className="carne-mock-code" aria-hidden="true">{Array.from({ length: 44 }, (_, index) => <i key={index} style={{ width: index % 3 ? 2 : 4 }} />)}</div>
      </figure>
    </section>
    </div>
  </>;
}
