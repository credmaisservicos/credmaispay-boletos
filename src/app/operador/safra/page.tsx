import { TableScroll } from "@/components/ui/data-table";
import { ErrorNote } from "@/components/ui";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { CountUp } from "@/components/operator/count-up";
import { CsvButton } from "@/components/operator/csv-button";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { readVintageFilter, readVintageRows, vintageDefaultRate } from "@/lib/operator/vintage";
import { selectAllPages } from "@/lib/queries/batch";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { formatCents } from "@/lib/ui/labels";
import "./safra.css";

const pct = (part: number, total: number) => total ? Math.round(part / total * 1000) / 10 : 0;
// Printed with a decimal comma (pt-BR); pct() stays numeric for the color scale.
const pctText = (part: number, total: number) => String(pct(part, total)).replace(".", ",");
const csvMoney = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

/** Vintage: of what each month sold, how much got 30/60/90+ days late (now or when it was paid). The heat map comes first. */
export default async function VintagePage({ searchParams }: { searchParams: Promise<{ loja?: string; segmento?: string; vendedor?: string }> }) {
  const { client, membership } = await requireOperator();
  const filters = readVintageFilter(await searchParams);
  const [report, { data: stores, error: storesError }, { data: agents, error: agentsError }] = await Promise.all([
    filters.valid ? client.rpc("vintage_installment_defaults", { p_store_id: filters.store, p_segment: filters.segment, p_agent_id: filters.seller }) : null,
    loadOperatorStoreOptions(client, "materials"),
    selectAllPages<{ user_id: string; full_name: string }>((from, to) => client.from("field_agents").select("user_id,full_name").order("user_id").range(from, to), Infinity),
  ]);
  const data = report?.error ? null : readVintageRows(report?.data);
  const rows = data ?? [];
  const error = !data;
  const tone = (value: number) => value >= 10 ? "is-bad" : value >= 5 ? "is-warn" : "";
  const month = (value: string) => new Intl.DateTimeFormat("pt-BR", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`));
  const total = rows.reduce((sum, row) => ({ sales: sum.sales + row.sales, financed: sum.financed + row.financed_cents, paid: sum.paid + row.paid_cents, late30: sum.late30 + row.late30_cents, late90: sum.late90 + row.late90_cents }), { sales: 0, financed: 0, paid: 0, late30: 0, late90: 0 });
  const storeName = (stores ?? []).find((item) => item.id === filters.store)?.name;
  const sellerName = agents.find((item) => item.user_id === filters.seller)?.full_name;
  const segments = Object.entries(STORE_SEGMENTS).sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  const sellers = [...agents].sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-BR") || a.user_id.localeCompare(b.user_id));
  const scope = [storeName, filters.segment && STORE_SEGMENTS[filters.segment], sellerName].filter(Boolean).join(" · ");
  const selectedStoreUnknown = !storeName && filters.store;
  const selectedSellerUnknown = !sellerName && filters.seller;

  return <div className="page-content ob-page sf-page">
    <header className="ob-hello">
      <div><p>Para cada mês de venda: quanto das parcelas atrasou 30, 60 ou 90 dias ou mais (em aberto hoje ou pagas com atraso).</p><h1>Inadimplência por safra</h1></div>
      <div className="ob-acts">
        <form method="get" className="sf-filter">
          <label className="screen-reader-only" htmlFor="sf-store">Loja</label><select id="sf-store" name="loja" defaultValue={filters.store ?? ""}>
            <option value="">Todas as lojas</option>{selectedStoreUnknown && <option value={selectedStoreUnknown}>Loja selecionada</option>}
            {(stores ?? []).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <label className="screen-reader-only" htmlFor="sf-segment">Segmento</label><select id="sf-segment" name="segmento" defaultValue={filters.segment ?? ""}>
            <option value="">Todos os segmentos</option>{segments.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <label className="screen-reader-only" htmlFor="sf-seller">Vendedor de rua</label><select id="sf-seller" name="vendedor" defaultValue={filters.seller ?? ""}>
            <option value="">Todos os vendedores de rua</option>{selectedSellerUnknown && <option value={selectedSellerUnknown}>Vendedor selecionado</option>}
            {sellers.map(item => <option key={item.user_id} value={item.user_id}>{item.full_name}</option>)}
          </select>
          <button className="ob-btn is-dark" type="submit">Ver</button>
        </form>
        {!error && operatorCan(membership.operator_role, "finance") && <CsvButton filename="inadimplencia-por-safra.csv" label="Exportar CSV" rows={[
          ["Mês da venda", "Vendas", "Parcelado (R$)", "Pago (R$)", "30+ dias (R$)", "60+ dias (R$)", "90+ dias (R$)",
            "FPD", "1ª parcelas observadas", "1ª parcelas em atraso", "1ª parcelas sem evidência", "SPD", "2ª parcelas observadas", "2ª parcelas em atraso", "2ª parcelas sem evidência"],
          ...rows.map((row) => [row.month.slice(0, 7), String(row.sales), csvMoney(row.financed_cents), csvMoney(row.paid_cents), csvMoney(row.late30_cents), csvMoney(row.late60_cents), csvMoney(row.late90_cents),
            vintageDefaultRate(row.first_late, row.first_observed) ?? "", String(row.first_observed), String(row.first_late), String(row.first_unverified),
            vintageDefaultRate(row.second_late, row.second_observed) ?? "", String(row.second_observed), String(row.second_late), String(row.second_unverified)]),
        ]} />}
      </div>
    </header>
    {!filters.valid ? <ErrorNote>Confira a loja, o segmento ou o vendedor selecionado.</ErrorNote> : error && <ErrorNote retry>Não foi possível calcular as safras.</ErrorNote>}
    {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
    {Boolean(agentsError) && <ErrorNote retry>Não foi possível carregar os vendedores de rua.</ErrorNote>}

    <section className="ob-card sf-map om-rise" aria-labelledby="sf-map-title">
      <div className="ob-head"><div><h2 id="sf-map-title">Mapa de calor das safras</h2><p>{scope ? `${scope} · ` : ""}Cada linha é um mês de venda. Em cada faixa, o percentual é o valor das parcelas que atingiram o atraso indicado dividido pelo total parcelado no mês.</p></div>
        <ul className="sf-legend" aria-label="Legenda"><li><i className="" /> até 5%</li><li><i className="is-warn" /> 5 a 10%</li><li><i className="is-bad" /> 10% ou mais</li></ul></div>
      {rows.length === 0 ? <div className="ob-ghost">{error ? "As safras aparecem aqui quando os dados carregarem." : "Nenhuma venda parcelada no recorte dos últimos 18 meses."}</div>
        : <TableScroll label="Mapa de calor das safras" className="sf-scroll"><table className="sf-table">
          <thead><tr><th scope="col">Mês da venda</th><th scope="col">Vendas</th><th scope="col">Parcelado</th><th scope="col">Pago</th><th scope="col">30+ dias</th><th scope="col">60+ dias</th><th scope="col">90+ dias</th></tr></thead>
          <tbody className="om-stagger">{rows.map((row) => <tr key={row.month}>
            <th scope="row" className="first-letter:uppercase">{month(row.month)}</th><td>{row.sales}</td><td>{formatCents(row.financed_cents)}</td>
            <td>{pctText(row.paid_cents, row.financed_cents)}%</td>
            {[row.late30_cents, row.late60_cents, row.late90_cents].map((value, index) => <td key={index} className="sf-heat" style={{ ["--heat" as string]: Math.min(1, pct(value, row.financed_cents) / 15) }}><span className={`sf-cell ${tone(pct(value, row.financed_cents))}`}>{pctText(value, row.financed_cents)}%</span><small>{formatCents(value)}</small><span className="screen-reader-only"> em parcelas com {[30, 60, 90][index]} dias ou mais de atraso, sobre {formatCents(row.financed_cents)} parcelados nesta safra</span></td>)}
          </tr>)}</tbody>
        </table></TableScroll>}
    </section>

    {rows.length > 0 && <section className="ob-card sf-map" aria-labelledby="sf-default-title">
      <div className="ob-head"><div><h2 id="sf-default-title">Atraso na primeira e na segunda parcela</h2><p>FPD e SPD medem a proporção de primeiras e segundas parcelas que chegaram ao fim do dia de vencimento sem pagamento registrado. A base usa vencimentos já encerrados no horário de Brasília.</p></div></div>
      <TableScroll label="Atraso na primeira e na segunda parcela" className="sf-scroll"><table className="sf-table">
        <thead><tr><th scope="col">Mês da venda</th><th scope="col">FPD · 1ª parcela</th><th scope="col">SPD · 2ª parcela</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.month}><th scope="row">{month(row.month)}</th>
          {([[row.first_late, row.first_observed, row.first_unverified], [row.second_late, row.second_observed, row.second_unverified]] as const).map(([late, base, unknown], index) => <td key={index}>
            <strong className="sf-cell">{vintageDefaultRate(late, base) ?? "Sem base observada"}</strong>
            {base > 0 && <small className="block">{late} em atraso de {base} observada(s)</small>}
            {unknown > 0 && <small className="block">{unknown} sem evidência suficiente</small>}
          </td>)}
        </tr>)}</tbody>
      </table></TableScroll>
    </section>}

    {!error && <div className="ob-grid sf-kpis">
      <section className="ob-card"><span className="ob-label">Parcelado no período</span><span className="ob-big"><CountUp value={total.financed} format="brl" /></span><small className="ob-quiet">{total.sales} venda(s) em {rows.length} mês(es)</small></section>
      <section className="ob-card"><span className="ob-label">Pago até hoje</span><span className="ob-big">{pctText(total.paid, total.financed)}%</span><small className="ob-quiet">{formatCents(total.paid)}</small></section>
      <section className="ob-card"><span className="ob-label">Atraso de 30+ dias</span><span className="ob-big">{pctText(total.late30, total.financed)}%</span><small className="ob-quiet">{formatCents(total.late30)}</small></section>
      <section className="ob-card"><span className="ob-label">Atraso de 90+ dias</span><span className={`ob-big${total.late90 ? " sf-bad" : ""}`}>{pctText(total.late90, total.financed)}%</span><small className="ob-quiet">{formatCents(total.late90)}</small></section>
    </div>}
    <p className="page-footnote">Safras recentes ainda não tiveram tempo de atrasar 60 ou 90 dias; compare meses com a mesma idade.</p>
  </div>;
}
