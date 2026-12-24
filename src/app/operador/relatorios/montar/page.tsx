import Link from "next/link";
import { FileSpreadsheet } from "lucide-react";
import { manageReportPreset, saveReportPreset } from "@/app/actions/personal-organization";
import { AdminConfirmAction } from "@/components/operator/admin-confirm-action";
import { AdminAlert, AdminBadge, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { DATASETS } from "@/lib/operator/report-builder";
import { parseReportDefinition } from "@/lib/operator/report-presets";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import "./operator-report-builder.css";

/** Choose report data and save reusable personal filters. */
export default async function ReportBuilderPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, membership } = await requireOperator();
  const canReadCpf = operatorCan(membership.operator_role, "credit");
  const params = await searchParams;
  const one = (key: string) => typeof params[key] === "string" ? params[key] as string : "";
  const [{ data: stores, error: storesError }, { data: presets, error: presetError }] = await Promise.all([
    loadOperatorStoreOptions(client, "reports"),
    client.from("operator_report_presets").select("id, title, definition").order("created_at", { ascending: false }).limit(100),
  ]);
  const selected = presets?.find((preset) => preset.id === one("modelo"));
  const parsed = parseReportDefinition(selected?.definition) ?? parseReportDefinition({ base: one("base") || "vendas", de: one("de"), ate: one("ate"), loja: one("loja"), status: one("status"), c: params.c ? Array.isArray(params.c) ? params.c : [params.c] : undefined });
  const values = parsed ? { ...parsed, c: parsed.c.filter((key) => canReadCpf || key !== "cpf") } : { base: "vendas", de: "", ate: "", loja: "", status: "", c: Object.keys(DATASETS.vendas.columns).filter((key) => canReadCpf || key !== "cpf") };
  const dataset = DATASETS[values.base];
  const columns = Object.entries(dataset.columns).filter(([key]) => canReadCpf || key !== "cpf");
  const storeLabel = values.loja ? (stores ?? []).find((store) => store.id === values.loja)?.name ?? "Loja indisponível" : "Todas as lojas";
  const periodLabel = values.de || values.ate ? `${values.de ? values.de.split("-").reverse().join("/") : "início"} a ${values.ate ? values.ate.split("-").reverse().join("/") : "hoje"}` : "Todo o histórico";

  return <AdminScreen>
    <AdminHeading eyebrow="Relatórios" title="Montar relatório" description="Escolha os dados, filtros e colunas para baixar uma planilha. O arquivo pode ter até 10 mil linhas." actions={<Link className="a2-button" href="/operador/relatorios">Voltar aos relatórios</Link>} />
    {storesError && <AdminAlert tone="warning">Não foi possível carregar as opções de loja.</AdminAlert>}
    {(presetError || params.erro || (params.modelo && !selected)) && <AdminAlert tone="danger">Não foi possível carregar ou salvar o modelo. Confira o nome, os filtros e as colunas selecionadas.</AdminAlert>}
    {params.salvo && <AdminAlert tone="success">Modelo salvo. Revise os filtros antes de baixar.</AdminAlert>}
    {params.excluido && <AdminAlert tone="success">Modelo excluído. Os registros dos relatórios foram preservados.</AdminAlert>}

    <form action="/operador/relatorios/montar/csv" method="get" className="a2-report-builder">
      <div className="a2-report-steps">
        <AdminPanel title="1. Base do relatório" description="Escolha o conjunto de registros que vai compor a planilha.">
          <input type="hidden" name="base" value={values.base} />
          <nav className="a2-report-datasets" aria-label="Base do relatório">{Object.entries(DATASETS).map(([key, item]) => <Link key={key} className="a2-report-dataset" href={`/operador/relatorios/montar?base=${key}`} aria-current={key === values.base ? "page" : undefined}><strong>{item.label}</strong>{key === values.base && <AdminBadge tone="info">Selecionada</AdminBadge>}</Link>)}</nav>
          <p className="a2-report-help">Ao trocar a base, escolha novamente os filtros e colunas.</p>
        </AdminPanel>

        <AdminPanel title="2. Período e filtros" description="Os campos disponíveis dependem da base selecionada.">
          <div className="a2-report-fields">
            <label className="a2-field"><span>{values.base === "parcelas" ? "Vencimento de" : "De"}</span><input name="de" type="date" defaultValue={values.de} /></label>
            <label className="a2-field"><span>Até</span><input name="ate" type="date" defaultValue={values.ate} /></label>
            <label className="a2-field"><span>Loja</span><select name="loja" defaultValue={values.loja}><option value="">Todas as lojas</option>{values.loja && !(stores ?? []).some((store) => store.id === values.loja) && <option value={values.loja}>Loja indisponível (sem registros)</option>}{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
            <label className="a2-field"><span>Situação</span><select name="status" defaultValue={values.status}><option value="">Todas</option>{Object.entries(dataset.statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          </div>
        </AdminPanel>

        <AdminPanel title="3. Colunas" description={`${values.c.length} de ${columns.length} selecionadas`}>
          <fieldset className="a2-report-columns"><legend className="screen-reader-only">Colunas da planilha</legend>{columns.map(([key, [label]]) => <label key={key}><input type="checkbox" name="c" value={key} defaultChecked={values.c.includes(key)} /><span>{label}</span></label>)}</fieldset>
        </AdminPanel>

        <AdminPanel title="4. Baixar ou salvar" description="Salve os filtros para reutilizá-los na sua conta.">
          <label className="a2-field"><span>Nome do modelo (opcional)</span><input name="preset_title" maxLength={80} defaultValue={one("preset_title") || selected?.title || ""} placeholder="Ex.: Parcelas vencidas da loja" /></label>
          <div className="a2-report-actions"><AdminSubmit formAction="/operador/relatorios/montar/csv" className="is-primary"><FileSpreadsheet size={15} aria-hidden="true" /> Baixar planilha</AdminSubmit><AdminSubmit formAction={saveReportPreset}>Salvar como novo modelo</AdminSubmit></div>
        </AdminPanel>
      </div>

      <aside className="a2-panel a2-report-summary" aria-label="Resumo aplicado"><h2>Resumo</h2><dl><div><dt>Base</dt><dd>{dataset.label}</dd></div><div><dt>Período</dt><dd>{periodLabel}</dd></div><div><dt>Loja</dt><dd>{storeLabel}</dd></div><div><dt>Situação</dt><dd>{values.status ? dataset.statuses[values.status] ?? "—" : "Todas"}</dd></div><div><dt>Colunas</dt><dd>{values.c.length} de {columns.length}</dd></div></dl><p className="a2-report-help">O resumo reflete os filtros carregados. Envie o formulário para aplicar alterações.</p></aside>
    </form>

    <AdminPanel title="Meus modelos" description="Só você vê os filtros salvos. Até 100 modelos por conta." className="a2-report-presets">
      {!presetError && !presets?.length ? <p className="a2-report-help">Nenhum modelo salvo. Monte um relatório e salve os filtros para reutilizá-los.</p> : <div className="a2-report-preset-list">{presets?.map((preset) => <article key={preset.id} className="a2-report-preset"><div><strong>{preset.title}</strong><Link className="a2-button" href={`/operador/relatorios/montar?modelo=${preset.id}`}>Aplicar modelo</Link></div><details><summary>Editar ou excluir</summary><div className="a2-report-preset-actions"><form action={manageReportPreset}><input type="hidden" name="id" value={preset.id} /><input type="hidden" name="operation" value="rename" /><label className="a2-field"><span>Novo nome</span><input name="title" minLength={2} maxLength={80} defaultValue={preset.title} required /></label><AdminSubmit>Renomear</AdminSubmit></form><form action={manageReportPreset}><input type="hidden" name="id" value={preset.id} /><input type="hidden" name="operation" value="duplicate" /><label className="a2-field"><span>Nome da cópia</span><input name="title" minLength={2} maxLength={80} defaultValue={`${String(preset.title).slice(0, 70)} (cópia)`} required /></label><AdminSubmit>Duplicar</AdminSubmit></form><AdminConfirmAction action={manageReportPreset} hidden={{ id: preset.id, operation: "delete" }} label="Excluir modelo" warning="Os filtros salvos serão removidos. Os registros do sistema permanecem." confirmLabel="Confirmo excluir este modelo" /></div></details></article>)}</div>}
    </AdminPanel>
  </AdminScreen>;
}
