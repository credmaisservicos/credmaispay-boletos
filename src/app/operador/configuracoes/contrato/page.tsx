import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { ReceiptText, Save } from "lucide-react";
import { saveContractTemplate } from "@/app/actions/contracts";
import { CONTRACT_PLACEHOLDERS, DEFAULT_CONTRACT_TEMPLATE } from "@/lib/contracts/template";
import { formatDateTime } from "@/lib/ui/labels";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const { data: templates, error: loadError } = await client.from("contract_templates").select("version, body, created_at").order("version", { ascending: false }).limit(1);
  if (loadError) throw new Error("Não foi possível carregar o modelo de contrato.");
  const template = templates?.[0];
  return <>
    <SettingsPageHeading section="contrato" />
    {params.contrato && <div className="info-banner" role="status">Modelo de contrato salvo como nova versão. Vale para as vendas concluídas daqui em diante.</div>}
    {params.erro === "contrato" && <div className="form-error mb-4" role="alert">O modelo precisa ter entre 50 e 50.000 caracteres.</div>}
    <div className="settings-section-body">
<section className="detail-card is-wide" id="contrato">
      <div className="form-panel-heading"><span className="form-step"><ReceiptText size={15} /></span><div><h2>Contrato do cliente</h2><p>{template ? `Versão ${template.version} em uso desde ${formatDateTime(template.created_at)}.` : "Nenhum modelo cadastrado: as vendas ficam sem contrato até você salvar um."} Cada venda nova gera o contrato com este texto; o cliente aceita pelo link do cliente.</p></div></div>
      <SettingsForm formKey="saveContractTemplate" action={saveContractTemplate} className="decision-form">
        <div className="form-field"><label htmlFor="contract-body">Texto do modelo</label><textarea id="contract-body" name="body" rows={16} defaultValue={template?.body ?? DEFAULT_CONTRACT_TEMPLATE} minLength={50} maxLength={50000} required aria-describedby="contract-body-help" /></div>
        <p className="form-microcopy" id="contract-body-help">Campos preenchidos automaticamente: {CONTRACT_PLACEHOLDERS.map((item) => `${item.key} (${item.label})`).join(" · ")}.</p>
        {!template && <p className="decision-error">O texto inicial é só um modelo. Revise com o jurídico antes de salvar e usar com clientes.</p>}
        <div><SettingsSubmitButton className="button-primary"><Save size={14} /> Salvar nova versão do contrato</SettingsSubmitButton></div>
      </SettingsForm>
    </section>
    </div>
  </>;
}
