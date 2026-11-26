import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { FileSpreadsheet } from "lucide-react";
import Link from "next/link";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { DATASETS } from "@/lib/operator/report-builder";
import { parseReportDefinition } from "@/lib/operator/report-presets";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import { PendingSubmit } from "@/components/pending-submit";
import { manageReportPreset, saveReportPreset } from "@/app/actions/personal-organization";
import "./montar.css";

/** Report builder: choose the base, period, store, status and columns, then download the spreadsheet. */
export default async function ReportBuilderPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const one = (key: string) => typeof params[key] === "string" ? params[key] as string : "";
  const [{ data: stores, error: storesError }, { data: presets, error: presetError }] = await Promise.all([
    loadOperatorStoreOptions(client, "reports"),
    client.from("operator_report_presets").select("id, title, definition").order("created_at", { ascending: false }).limit(100),
  ]);
  const selected = presets?.find((preset) => preset.id === one("modelo"));
  const parsed = parseReportDefinition(selected?.definition) ?? parseReportDefinition({ base: one("base") || "vendas", de: one("de"), ate: one("ate"), loja: one("loja"), status: one("status"), c: params.c ? Array.isArray(params.c) ? params.c : [params.c] : undefined });
  const values = parsed ?? { base: "vendas", de: "", ate: "", loja: "", status: "", c: Object.keys(DATASETS.vendas.columns) };
  const base = values.base;
  const dataset = DATASETS[base];
  const storeLabel = values.loja ? (stores ?? []).find((store) => store.id === values.loja)?.name ?? "Loja indisponível" : "Todas as lojas";
  const periodLabel = values.de || values.ate ? `${values.de ? values.de.split("-").reverse().join("/") : "início"} a ${values.ate ? values.ate.split("-").reverse().join("/") : "hoje"}` : "Todo o histórico";
  return <div className="page-content ob-page mr-page">
    {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
    <header className="ob-hello">
      <div><p>Escolha a base, o período, a loja e as colunas. A planilha abre no Excel ou no Google Planilhas (até 10 mil linhas).</p><h1>Montar relatório</h1></div>
      <div className="ob-acts"><Link className="ob-btn" href="/operador/relatorios">Relatórios financeiros</Link></div>
    </header>
    {(presetError || params.erro || (params.modelo && !selected)) && <ErrorNote retry>Não foi possível carregar ou salvar o modelo. Confira o nome, os filtros e as colunas selecionadas.</ErrorNote>}
    {params.salvo && <p className="record-action-feedback" role="status">Modelo salvo na sua conta. Revise os filtros antes de baixar.</p>}
    {params.excluido && <p className="record-action-feedback" role="status">Modelo excluído. Os registros dos relatórios foram preservados.</p>}

    <form action="/operador/relatorios/montar/csv" method="get" className="mr-wizard">
      <input type="hidden" name="base" value={base} />
      <div className="mr-steps om-stagger">
        <section className="ob-card mr-step" aria-labelledby="mr-1">
          <h2 id="mr-1"><span className="mr-num">1</span> Base do relatório</h2>
          <nav className="ob-chips" aria-label="Base do relatório">{Object.entries(DATASETS).map(([key, item]) => <Link key={key} className="ob-chip" href={`/operador/relatorios/montar?base=${key}`} aria-current={key === base ? "true" : undefined}>{item.label}</Link>)}</nav>
          <p className="ob-quiet">Trocar a base zera os filtros abaixo.</p>
        </section>
        <section className="ob-card mr-step" aria-labelledby="mr-2">
          <h2 id="mr-2"><span className="mr-num">2</span> Período, loja e situação</h2>
          <div className="mr-grid">
            <div className="form-field"><label htmlFor="rb-from">{base === "parcelas" ? "Vencimento de" : "De"}</label><input id="rb-from" name="de" type="date" defaultValue={values.de} /></div>
            <div className="form-field"><label htmlFor="rb-to">Até</label><input id="rb-to" name="ate" type="date" defaultValue={values.ate} /></div>
            <div className="form-field"><label htmlFor="rb-store">Loja</label><select id="rb-store" name="loja" defaultValue={values.loja}><option value="">Todas</option>{values.loja && !(stores ?? []).some((store) => store.id === values.loja) && <option value={values.loja}>Loja indisponível (sem registros)</option>}{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></div>
            <div className="form-field"><label htmlFor="rb-status">Situação</label><select id="rb-status" name="status" defaultValue={values.status}><option value="">Todas</option>{Object.entries(dataset.statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
          </div>
        </section>
        <section className="ob-card mr-step" aria-labelledby="mr-3">
          <h2 id="mr-3"><span className="mr-num">3</span> Colunas da planilha</h2>
          <fieldset className="form-field"><legend className="screen-reader-only">Colunas</legend>
            <div className="mr-cols">{Object.entries(dataset.columns).map(([key, [label]]) => <label key={key} className="cancel-confirm"><input type="checkbox" name="c" value={key} defaultChecked={values.c.includes(key)} /> {label}</label>)}</div>
          </fieldset>
        </section>
        <section className="ob-card mr-step" aria-labelledby="mr-4">
          <h2 id="mr-4"><span className="mr-num">4</span> Revisar e baixar</h2>
          <div className="form-field"><label htmlFor="preset-title">Nome do modelo (para salvar estes filtros)</label><input id="preset-title" name="preset_title" maxLength={80} defaultValue={one("preset_title") || selected?.title || ""} placeholder="Ex.: Parcelas em atraso da loja" /></div>
          <div className="mr-acts">
            <button className="ob-btn is-dark" type="submit"><FileSpreadsheet size={14} aria-hidden="true" /> Baixar planilha</button>
            <PendingSubmit className="ob-btn" formAction={saveReportPreset} pendingLabel="Salvando modelo…">Salvar como novo modelo</PendingSubmit>
          </div>
        </section>
      </div>
      <aside className="ob-card mr-summary" aria-label="Resumo do relatório">
        <h2>Resumo</h2>
        <dl><div><dt>Base</dt><dd>{dataset.label}</dd></div><div><dt>Período</dt><dd>{periodLabel}</dd></div><div><dt>Loja</dt><dd>{storeLabel}</dd></div><div><dt>Situação</dt><dd>{values.status ? dataset.statuses[values.status] ?? "—" : "Todas"}</dd></div><div><dt>Colunas</dt><dd>{values.c.length} de {Object.keys(dataset.columns).length}</dd></div></dl>
        <p className="ob-quiet">O resumo mostra o que está aplicado agora. Depois de mudar um campo, baixe ou salve o modelo para ver o resultado.</p>
      </aside>
    </form>

    <section className="ob-card" aria-labelledby="mr-presets"><div className="ob-head"><div><h2 id="mr-presets">Meus modelos</h2><p>Somente você vê estes filtros salvos. Até 100 modelos por conta.</p></div><span className="ob-chip">{presets?.length ?? 0}</span></div>
      {!presetError && !presets?.length && <div className="ob-ghost">Nenhum modelo ainda. Monte o relatório acima e use “Salvar como novo modelo” para reutilizar depois.</div>}
      <ul className="ob-list">{presets?.map((preset) => <li key={preset.id}><div><span className="ob-txt"><strong>{preset.title}</strong></span><Link className="ob-chip" href={`/operador/relatorios/montar?modelo=${preset.id}`}>Aplicar modelo</Link><ActionMenu title={`Modelo: ${preset.title}`}><form action={manageReportPreset} className="decision-form"><input type="hidden" name="id" value={preset.id} /><input type="hidden" name="operation" value="rename" /><label>Novo nome<input name="title" minLength={2} maxLength={80} defaultValue={preset.title} required /></label><PendingSubmit className="button-secondary">Renomear modelo</PendingSubmit></form><form action={manageReportPreset} className="decision-form"><input type="hidden" name="id" value={preset.id} /><input type="hidden" name="operation" value="duplicate" /><label>Nome da cópia<input name="title" minLength={2} maxLength={80} defaultValue={`${String(preset.title).slice(0, 70)} (cópia)`} required /></label><PendingSubmit className="button-secondary">Duplicar modelo</PendingSubmit></form><ConfirmAction action={manageReportPreset} hidden={{ id: preset.id, operation: "delete" }} label="Excluir modelo" warning="Os filtros salvos serão removidos. As vendas, parcelas e solicitações permanecem no sistema." confirmLabel="Confirmo a exclusão deste modelo" /></ActionMenu></div></li>)}</ul></section>
  </div>;
}
