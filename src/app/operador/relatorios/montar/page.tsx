import { FileSpreadsheet } from "lucide-react";
import Link from "next/link";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { DATASETS } from "@/lib/operator/report-builder";
import { parseReportDefinition } from "@/lib/operator/report-presets";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import { PendingSubmit } from "@/components/pending-submit";
import { manageReportPreset, saveReportPreset } from "@/app/actions/personal-organization";

/** Report builder: choose the base, period, store, status and columns, then download the spreadsheet. */
export default async function ReportBuilderPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const one = (key: string) => typeof params[key] === "string" ? params[key] as string : "";
  const [{ data: stores }, { data: presets, error: presetError }] = await Promise.all([
    client.from("stores").select("id, name").not("slug", "like", "loja-teste-qa-%").order("name").limit(1000),
    client.from("operator_report_presets").select("id, title, definition").order("created_at", { ascending: false }).limit(100),
  ]);
  const selected = presets?.find((preset) => preset.id === one("modelo"));
  const parsed = parseReportDefinition(selected?.definition) ?? parseReportDefinition({ base: one("base") || "vendas", de: one("de"), ate: one("ate"), loja: one("loja"), status: one("status"), c: params.c ? Array.isArray(params.c) ? params.c : [params.c] : undefined });
  const values = parsed ?? { base: "vendas", de: "", ate: "", loja: "", status: "", c: Object.keys(DATASETS.vendas.columns) };
  const base = values.base;
  const dataset = DATASETS[base];
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Resultados</p><h1>Montar relatório</h1><p>Escolha a base, o período, a loja e as colunas. A planilha abre no Excel ou no Google Planilhas (até 10 mil linhas).</p></div></div>
    {(presetError || params.erro || (params.modelo && !selected)) && <ErrorNote retry>Não foi possível carregar ou salvar o modelo. Confira o nome, os filtros e as colunas selecionadas.</ErrorNote>}
    {params.salvo && <p className="record-action-feedback" role="status">Modelo salvo na sua conta. Revise os filtros antes de baixar.</p>}
    {params.excluido && <p className="record-action-feedback" role="status">Modelo excluído. Os registros dos relatórios foram preservados.</p>}
    <FilterChips active={base} items={Object.entries(DATASETS).map(([key, item]) => ({ key, label: item.label, href: `/operador/relatorios/montar?base=${key}` }))} />
    <form action="/operador/relatorios/montar/csv" method="get" className="detail-card decision-form">
      <input type="hidden" name="base" value={base} />
      <div className="form-grid">
        <div className="form-field"><label htmlFor="rb-from">{base === "parcelas" ? "Vencimento de" : "De"}</label><input id="rb-from" name="de" type="date" defaultValue={values.de} /></div>
        <div className="form-field"><label htmlFor="rb-to">Até</label><input id="rb-to" name="ate" type="date" defaultValue={values.ate} /></div>
        <div className="form-field"><label htmlFor="rb-store">Loja</label><select id="rb-store" name="loja" defaultValue={values.loja}><option value="">Todas</option>{values.loja && !(stores ?? []).some((store) => store.id === values.loja) && <option value={values.loja}>Loja indisponível (sem registros)</option>}{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></div>
        <div className="form-field"><label htmlFor="rb-status">Situação</label><select id="rb-status" name="status" defaultValue={values.status}><option value="">Todas</option>{Object.entries(dataset.statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
      </div>
      <fieldset className="form-field"><legend>Colunas</legend>
        <div className="flex flex-wrap gap-3">{Object.entries(dataset.columns).map(([key, [label]]) => <label key={key} className="cancel-confirm"><input type="checkbox" name="c" value={key} defaultChecked={values.c.includes(key)} /> {label}</label>)}</div>
      </fieldset>
      <button className="button-primary" type="submit"><FileSpreadsheet size={14} /> Baixar planilha</button>
      <div className="form-field"><label htmlFor="preset-title">Nome do modelo (para salvar estes filtros)</label><input id="preset-title" name="preset_title" maxLength={80} defaultValue={one("preset_title") || selected?.title || ""} placeholder="Ex.: Parcelas em atraso da loja" /></div>
      <PendingSubmit className="button-secondary" formAction={saveReportPreset} pendingLabel="Salvando modelo…">Salvar como novo modelo</PendingSubmit>
    </form>
    <section className="panel mt-4"><div className="panel-header"><div><h2>Meus modelos</h2><p>Somente você vê estes filtros salvos. Até 100 modelos por conta.</p></div></div>{!presetError && !presets?.length && <p className="empty-state">Salve os filtros acima para reutilizar um relatório.</p>}<ul className="action-list">{presets?.map((preset) => <li className="action-item" key={preset.id}><strong>{preset.title}</strong><div className="inline-actions"><Link className="button-secondary" href={`/operador/relatorios/montar?modelo=${preset.id}`}>Aplicar modelo</Link><ActionMenu title={`Modelo: ${preset.title}`}><form action={manageReportPreset} className="decision-form"><input type="hidden" name="id" value={preset.id} /><input type="hidden" name="operation" value="rename" /><label>Novo nome<input name="title" minLength={2} maxLength={80} defaultValue={preset.title} required /></label><PendingSubmit className="button-secondary">Renomear modelo</PendingSubmit></form><form action={manageReportPreset} className="decision-form"><input type="hidden" name="id" value={preset.id} /><input type="hidden" name="operation" value="duplicate" /><label>Nome da cópia<input name="title" minLength={2} maxLength={80} defaultValue={`${String(preset.title).slice(0, 70)} (cópia)`} required /></label><PendingSubmit className="button-secondary">Duplicar modelo</PendingSubmit></form><ConfirmAction action={manageReportPreset} hidden={{ id: preset.id, operation: "delete" }} label="Excluir modelo" warning="Os filtros salvos serão removidos. As vendas, parcelas e solicitações permanecem no sistema." confirmLabel="Confirmo a exclusão deste modelo" /></ActionMenu></div></li>)}</ul></section>
  </div>;
}
