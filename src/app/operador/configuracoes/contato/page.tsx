import { formatCnpj } from "@/lib/validation/cnpj";
import { saveBeneficiaryContact } from "@/app/actions/fees";
import { AdminAlert, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSettingsForm } from "@/components/operator/admin-settings";
import { AdminSettingsHeading } from "@/components/operator/admin-settings-history";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { requireOperatorPermission } from "@/lib/operator/context";
import type { SettingsSearchParams } from "../settings-page-heading";

export default async function BeneficiaryContactSettings({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const [{ data: settings, error }, params] = await Promise.all([
    client.from("platform_settings").select("beneficiary_legal_name, beneficiary_cnpj, support_phone, support_email, beneficiary_address").eq("singleton", true).maybeSingle(),
    searchParams,
  ]);
  if (error || !settings) throw new Error("Não foi possível carregar os dados impressos no carnê.");
  const complete = Boolean(settings.beneficiary_legal_name && settings.beneficiary_cnpj && settings.support_phone && settings.support_email);
  return <AdminScreen>
    <AdminSettingsHeading section="contato" />
    {params.contato && <AdminAlert tone="success">Dados atualizados. Os novos carnês usarão as informações salvas.</AdminAlert>}
    {params.erro === "contato" && <AdminAlert tone="danger">Confira o CNPJ e o e-mail de atendimento.</AdminAlert>}
    {!complete && <AdminAlert tone="warning">Cadastro incompleto. Preencha razão social, CNPJ e canais de atendimento antes de emitir novos documentos. Contratos aceitos mantêm os dados originais.</AdminAlert>}
    <div className="a2-settings-columns">
      <AdminPanel title="Dados da administradora" description="Esses dados aparecem no carnê e no contrato do cliente. Campos vazios não são impressos.">
        <AdminSettingsForm formKey="beneficiary-contact" action={saveBeneficiaryContact} className="a2-form a2-contact-fields">
          <label className="a2-field">Razão social<input name="legal_name" maxLength={180} defaultValue={settings.beneficiary_legal_name ?? ""} /></label>
          <label className="a2-field">CNPJ<input name="cnpj" autoCapitalize="characters" maxLength={18} placeholder="00.000.000/0000-00" defaultValue={settings.beneficiary_cnpj ? formatCnpj(settings.beneficiary_cnpj) : ""} /></label>
          <label className="a2-field">Telefone<input name="phone" type="tel" maxLength={30} defaultValue={settings.support_phone ?? ""} /></label>
          <label className="a2-field">E-mail<input name="email" type="email" autoCapitalize="none" spellCheck={false} autoComplete="email" maxLength={254} defaultValue={settings.support_email ?? ""} /></label>
          <label className="a2-field a2-field-wide">Endereço<input name="address" maxLength={300} placeholder="Rua, número, bairro, cidade/UF, CEP" defaultValue={settings.beneficiary_address ?? ""} /></label>
          <AdminSubmit>Salvar dados</AdminSubmit>
        </AdminSettingsForm>
      </AdminPanel>
      <AdminPanel title="Prévia do carnê" description="Exemplo do bloco de contato impresso para o cliente.">
        <div className="a2-referral-preview"><strong>{settings.beneficiary_legal_name || "Razão social"}</strong><span>{settings.beneficiary_cnpj ? `CNPJ ${formatCnpj(settings.beneficiary_cnpj)}` : "CNPJ não informado"}</span><span>{settings.beneficiary_address || "Endereço não informado"}</span><span>{settings.support_phone || "Telefone não informado"}</span><span>{settings.support_email || "E-mail não informado"}</span></div>
      </AdminPanel>
    </div>
  </AdminScreen>;
}
