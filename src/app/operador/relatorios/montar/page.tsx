import { FileSpreadsheet } from "lucide-react";
import { FilterChips } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { DATASETS } from "@/lib/operator/report-builder";

/** Report builder: choose the base, period, store, status and columns, then download the spreadsheet. */
export default async function ReportBuilderPage({ searchParams }: { searchParams: Promise<{ base?: string }> }) {
  const { client } = await requireOperator();
  const baseParam = (await searchParams).base ?? "";
  const base = baseParam in DATASETS ? baseParam : "vendas";
  const dataset = DATASETS[base];
  const { data: stores } = await client.from("stores").select("id, name").not("slug", "like", "loja-teste-qa-%").order("name").limit(1000);
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Relatórios</p><h1>Montar relatório</h1><p>Escolha a base, o período, a loja e as colunas. A planilha abre no Excel ou no Google Planilhas (até 10 mil linhas).</p></div></div>
    <FilterChips active={base} items={Object.entries(DATASETS).map(([key, item]) => ({ key, label: item.label, href: `/operador/relatorios/montar?base=${key}` }))} />
    <form action="/operador/relatorios/montar/csv" method="get" className="detail-card decision-form">
      <input type="hidden" name="base" value={base} />
      <div className="form-grid">
        <div className="form-field"><label htmlFor="rb-from">{base === "parcelas" ? "Vencimento de" : "De"}</label><input id="rb-from" name="de" type="date" /></div>
        <div className="form-field"><label htmlFor="rb-to">Até</label><input id="rb-to" name="ate" type="date" /></div>
        <div className="form-field"><label htmlFor="rb-store">Loja</label><select id="rb-store" name="loja" defaultValue=""><option value="">Todas</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></div>
        <div className="form-field"><label htmlFor="rb-status">Situação</label><select id="rb-status" name="status" defaultValue=""><option value="">Todas</option>{Object.entries(dataset.statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
      </div>
      <fieldset className="form-field"><legend>Colunas</legend>
        <div className="flex flex-wrap gap-3">{Object.entries(dataset.columns).map(([key, [label]]) => <label key={key} className="cancel-confirm"><input type="checkbox" name="c" value={key} defaultChecked /> {label}</label>)}</div>
      </fieldset>
      <button className="button-primary" type="submit"><FileSpreadsheet size={14} /> Baixar planilha</button>
    </form>
  </div>;
}
