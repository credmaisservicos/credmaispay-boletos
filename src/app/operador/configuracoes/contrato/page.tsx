import { saveContractTemplate } from "@/app/actions/contracts";
import { CONTRACT_PLACEHOLDERS } from "@/lib/contracts/template";
import { formatDateTime } from "@/lib/ui/labels";
import { requireOperatorPermission } from "@/lib/operator/context";
import { AdminContractPreview, AdminLoadContractVersion } from "@/components/operator/admin-contract-editor";
import { AdminAlert, AdminMetric, AdminMetrics, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { AdminSettingsForm } from "@/components/operator/admin-settings";
import { AdminSettingsHeading } from "@/components/operator/admin-settings-history";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import type { SettingsSearchParams } from "../settings-page-heading";

export default async function ContractTemplateSettings({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const historyPage = Math.min(10000, Math.max(1, Number.parseInt(params.pagina ?? "1", 10) || 1));
  const [{ data: latest, error: loadError }, { data: versions, error: historyError }] = await Promise.all([
    client.from("contract_templates").select("version, body, created_at").order("version", { ascending: false }).limit(1),
    client.from("contract_templates").select("version, body, created_at").order("version", { ascending: false }).range((historyPage - 1) * 50, historyPage * 50 - 1),
  ]);
  if (loadError || historyError) throw new Error("Não foi possível carregar o modelo de contrato.");
  const current = latest?.[0];
  const version = current?.version ?? 0;
  const size = current?.body.length ?? 0;
  const fields = current ? CONTRACT_PLACEHOLDERS.filter((item) => current.body.includes(item.key)).length : 0;
  return <AdminScreen>
    <AdminSettingsHeading section="contrato" />
    {params.contrato && <AdminAlert tone="success">Nova versão salva. Ela será usada nas próximas vendas.</AdminAlert>}
    {params.erro === "contrato" && <AdminAlert tone="danger">O modelo precisa ter entre 50 e 50.000 caracteres.</AdminAlert>}
    {params.erro === "contrato-campos" && <AdminAlert tone="danger">Inclua total a pagar, parcelas, vencimentos, multa, juros, CET anual e os dados da credora.</AdminAlert>}
    {params.erro === "contrato-salvar" && <AdminAlert tone="danger">Não foi possível salvar a versão. Confira o texto e tente novamente.</AdminAlert>}
    <AdminMetrics><AdminMetric label="Versão em uso" value={version || "Sem modelo"} /><AdminMetric label="Desde" value={current ? formatDateTime(current.created_at) : "—"} /><AdminMetric label="Caracteres" value={size.toLocaleString("pt-BR")} /><AdminMetric label="Campos automáticos" value={`${fields}/${CONTRACT_PLACEHOLDERS.length}`} /></AdminMetrics>
    <AdminPanel title="Modelo de contrato do cliente" description="Cada venda nova gera um contrato com este texto. O cliente aceita pelo app; contratos já aceitos não mudam.">
      {!current && <AdminAlert tone="warning">Nenhum modelo está cadastrado. Novas vendas ficam sem contrato até você salvar a primeira versão.</AdminAlert>}
      <AdminSettingsForm formKey="contract-template" action={saveContractTemplate} className="a2-form a2-contract-form">
        <label className="a2-field">Texto do modelo<textarea id="contract-body" name="body" rows={18} defaultValue={current?.body ?? ""} minLength={50} maxLength={50000} required aria-describedby="contract-fields-help" /></label>
        <p className="a2-helptext" id="contract-fields-help">Campos disponíveis: {CONTRACT_PLACEHOLDERS.map((item) => `${item.key} (${item.label})`).join(" · ")}.</p>
        <AdminContractPreview initialBody={current?.body ?? ""} />
        <AdminSubmit>Salvar nova versão</AdminSubmit>
      </AdminSettingsForm>
    </AdminPanel>
    <AdminPanel title="Versões anteriores" description="Consulte um texto ou carregue uma cópia no editor antes de salvar uma nova versão.">
      {!versions?.length ? <p className="a2-empty">Nenhuma versão foi salva.</p> : <AdminTable label="Versões do contrato"><thead><tr><th>Versão</th><th>Data</th><th>Caracteres</th><th>Texto</th><th></th></tr></thead><tbody>{versions.map((item) => <tr key={item.version}><td>{item.version}{item.version === version && <AdminAlert tone="success">Em uso</AdminAlert>}</td><td>{formatDateTime(item.created_at)}</td><td>{item.body.length.toLocaleString("pt-BR")}</td><td><details><summary className="a2-button is-secondary">Consultar</summary><pre className="a2-contract-version-text">{item.body}</pre></details></td><td><AdminLoadContractVersion body={item.body} /></td></tr>)}</tbody></AdminTable>}
      <div className="a2-pagination"><span>Página {historyPage}</span><div>{historyPage > 1 && <a href={`?pagina=${historyPage - 1}`}>Mais recentes</a>}{versions?.length === 50 && <a href={`?pagina=${historyPage + 1}`}>Mais antigas</a>}</div></div>
    </AdminPanel>
  </AdminScreen>;
}
