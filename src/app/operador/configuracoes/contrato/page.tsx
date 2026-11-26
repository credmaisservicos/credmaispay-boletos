import { ActionMenu } from "@/components/action-menu";
import Link from "next/link";
import { ContractPreview, LoadContractVersion } from "@/components/operator/contract-preview";
import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { ReceiptText, Save } from "lucide-react";
import { saveContractTemplate } from "@/app/actions/contracts";
import { CONTRACT_PLACEHOLDERS } from "@/lib/contracts/template";
import { formatDateTime } from "@/lib/ui/labels";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const historyPage = Math.min(10000, Math.max(1, Number.parseInt(params.pagina ?? "1", 10) || 1));
  const [{ data: latest, error: loadError }, { data: templates, error: historyError }] = await Promise.all([
    client.from("contract_templates").select("version, body, created_at").order("version", { ascending: false }).limit(1),
    client.from("contract_templates").select("version, body, created_at").order("version", { ascending: false }).range((historyPage - 1) * 50, historyPage * 50 - 1),
  ]);
  if (loadError || historyError) throw new Error("Não foi possível carregar o modelo de contrato.");
  const template = latest?.[0];
  return <>
    <SettingsPageHeading section="contrato" />
    {params.contrato && <div className="info-banner" role="status">Modelo de contrato salvo como nova versão. Vale para as vendas concluídas daqui em diante.</div>}
    {params.erro === "contrato" && <div className="form-error mb-4" role="alert">O modelo precisa ter entre 50 e 50.000 caracteres.</div>}
    {params.erro === "contrato-campos" && <div className="form-error mb-4" role="alert">O modelo precisa incluir total a pagar, parcelas, vencimentos, multa, juros, CET anual, razão social e CNPJ da credora.</div>}
    {params.erro === "contrato-salvar" && <div className="form-error mb-4" role="alert">Não foi possível salvar a versão. Confira o texto e tente novamente.</div>}
    <div className="settings-section-body">
<ul className="settings-facts is-static">
      <li><small>Versão em uso</small><strong>{template ? template.version : "—"}</strong></li>
      <li><small>Desde</small><strong>{template ? formatDateTime(template.created_at) : "Sem modelo"}</strong></li>
      <li><small>Tamanho</small><strong>{template ? `${template.body.length.toLocaleString("pt-BR")} caracteres` : "—"}</strong></li>
      <li><small>Campos automáticos usados</small><strong>{template ? `${CONTRACT_PLACEHOLDERS.filter((item) => template.body.includes(item.key)).length} de ${CONTRACT_PLACEHOLDERS.length}` : "—"}</strong></li>
    </ul>
<section className="detail-card is-wide" id="contrato">
      <div className="form-panel-heading"><span className="form-step"><ReceiptText size={15} /></span><div><h2>Contrato do cliente</h2><p>{template ? `Versão ${template.version} em uso desde ${formatDateTime(template.created_at)}.` : "Nenhum modelo cadastrado: as vendas ficam sem contrato até você salvar um."} Cada venda nova gera o contrato com este texto; o cliente aceita pelo link do cliente.</p></div></div>
      <SettingsForm formKey="saveContractTemplate" action={saveContractTemplate} className="decision-form">
        <div className="form-field"><label htmlFor="contract-body">Texto do modelo</label><textarea id="contract-body" name="body" rows={16} defaultValue={template?.body ?? ""} minLength={50} maxLength={50000} required aria-describedby="contract-body-help" /></div>
        <p className="form-microcopy" id="contract-body-help">Campos preenchidos automaticamente: {CONTRACT_PLACEHOLDERS.map((item) => `${item.key} (${item.label})`).join(" · ")}.</p>
        <ContractPreview initialBody={template?.body ?? ""} />
        <div><SettingsSubmitButton className="button-primary"><Save size={14} /> Salvar nova versão do contrato</SettingsSubmitButton></div>
      </SettingsForm>
    </section>
      <section className="detail-card is-wide mt-3"><h2>Histórico de versões</h2><p>Carregue uma versão anterior para conferir as mudanças no editor antes de salvar.</p>
        {(templates ?? []).map(item => <div key={item.version} className="action-item"><div><strong>Versão {item.version}</strong><small>{formatDateTime(item.created_at)}</small></div><ActionMenu title={`Versão ${item.version}`}>
          <details><summary className="disclosure-button">Consultar texto</summary><pre className="whitespace-pre-wrap font-sans text-sm">{item.body}</pre></details>
          <LoadContractVersion body={item.body} />
        </ActionMenu></div>)}
        <nav className="inline-actions" aria-label="Páginas do histórico">{historyPage > 1 && <Link className="button-secondary" href={`?pagina=${historyPage - 1}`}>Versões mais recentes</Link>}{templates?.length === 50 && <Link className="button-secondary" href={`?pagina=${historyPage + 1}`}>Versões anteriores</Link>}</nav>
      </section>
    </div>
  </>;
}
