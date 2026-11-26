import { ErrorNote } from "@/components/ui";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { CountUp } from "@/components/operator/count-up";
import { CsvButton } from "@/components/operator/csv-button";
import { requireOperator } from "@/lib/operator/context";
import { formatCents } from "@/lib/ui/labels";
import "./safra.css";

type Row = { month: string; sales: number; financed_cents: number; late30_cents: number; late60_cents: number; late90_cents: number; paid_cents: number };
const pct = (part: number, total: number) => total ? Math.round(part / total * 1000) / 10 : 0;
// Printed with a decimal comma (pt-BR); pct() stays numeric for the color scale.
const pctText = (part: number, total: number) => String(pct(part, total)).replace(".", ",");
const csvMoney = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Vintage: of what each month sold, how much got 30/60/90+ days late (now or when it was paid). The heat map comes first. */
export default async function VintagePage({ searchParams }: { searchParams: Promise<{ loja?: string }> }) {
  const { client } = await requireOperator();
  const store = (await searchParams).loja;
  const storeId = store && UUID.test(store) ? store : null;
  const [{ data, error }, { data: stores, error: storesError }] = await Promise.all([
    client.rpc("vintage_report", { p_store_id: storeId }),
    loadOperatorStoreOptions(client, "materials"),
  ]);
  const rows = ((data ?? []) as Row[]).map((row) => ({ ...row, sales: Number(row.sales), financed_cents: Number(row.financed_cents), late30_cents: Number(row.late30_cents), late60_cents: Number(row.late60_cents), late90_cents: Number(row.late90_cents), paid_cents: Number(row.paid_cents) }));
  const tone = (value: number) => value >= 10 ? "is-bad" : value >= 5 ? "is-warn" : "";
  const month = (value: string) => new Intl.DateTimeFormat("pt-BR", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`));
  const total = rows.reduce((sum, row) => ({ sales: sum.sales + row.sales, financed: sum.financed + row.financed_cents, paid: sum.paid + row.paid_cents, late30: sum.late30 + row.late30_cents, late90: sum.late90 + row.late90_cents }), { sales: 0, financed: 0, paid: 0, late30: 0, late90: 0 });
  const storeName = (stores ?? []).find((item) => item.id === storeId)?.name;

  return <div className="page-content ob-page sf-page">
    <header className="ob-hello">
      <div><p>Para cada mês de venda: quanto das parcelas atrasou 30, 60 ou 90 dias ou mais (em aberto hoje ou pagas com atraso).</p><h1>Inadimplência por safra</h1></div>
      <div className="ob-acts">
        <form method="get" className="sf-filter"><label className="screen-reader-only" htmlFor="sf-store">Loja</label><select id="sf-store" name="loja" defaultValue={storeId ?? ""}><option value="">Todas as lojas</option>{(stores ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><button className="ob-btn is-dark" type="submit">Ver</button></form>
        {!error && <CsvButton filename="inadimplencia-por-safra.csv" label="Exportar CSV" rows={[["Mês da venda", "Vendas", "Parcelado (R$)", "Pago (R$)", "30+ dias (R$)", "60+ dias (R$)", "90+ dias (R$)"], ...rows.map((row) => [row.month.slice(0, 7), String(row.sales), csvMoney(row.financed_cents), csvMoney(row.paid_cents), csvMoney(row.late30_cents), csvMoney(row.late60_cents), csvMoney(row.late90_cents)])]} />}
      </div>
    </header>
    {error && <ErrorNote>Não foi possível calcular as safras.</ErrorNote>}
    {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}

    <section className="ob-card sf-map om-rise" aria-labelledby="sf-map-title">
      <div className="ob-head"><div><h2 id="sf-map-title">Mapa de calor das safras</h2><p>{storeName ? `${storeName} · ` : ""}Cada linha é um mês de venda. Em cada faixa, o percentual é o valor das parcelas que atingiram o atraso indicado dividido pelo total parcelado no mês.</p></div>
        <ul className="sf-legend" aria-label="Legenda"><li><i className="" /> até 5%</li><li><i className="is-warn" /> 5 a 10%</li><li><i className="is-bad" /> 10% ou mais</li></ul></div>
      {rows.length === 0 ? <div className="ob-ghost">{error ? "As safras aparecem aqui quando os dados carregarem." : storeName ? "Esta loja não vendeu nos últimos 18 meses. Escolha outra loja ou veja todas." : "Nenhuma venda nos últimos 18 meses. As safras aparecem com a primeira venda parcelada."}</div>
        : <div className="sf-scroll"><table className="sf-table">
          <thead><tr><th scope="col">Mês da venda</th><th scope="col">Vendas</th><th scope="col">Parcelado</th><th scope="col">Pago</th><th scope="col">30+ dias</th><th scope="col">60+ dias</th><th scope="col">90+ dias</th></tr></thead>
          <tbody className="om-stagger">{rows.map((row) => <tr key={row.month}>
            <th scope="row" className="first-letter:uppercase">{month(row.month)}</th><td>{row.sales}</td><td>{formatCents(row.financed_cents)}</td>
            <td>{pctText(row.paid_cents, row.financed_cents)}%</td>
            {[row.late30_cents, row.late60_cents, row.late90_cents].map((value, index) => <td key={index} className="sf-heat" style={{ ["--heat" as string]: Math.min(1, pct(value, row.financed_cents) / 15) }}><span className={`sf-cell ${tone(pct(value, row.financed_cents))}`}>{pctText(value, row.financed_cents)}%</span><small>{formatCents(value)}</small><span className="screen-reader-only"> em parcelas com {[30, 60, 90][index]} dias ou mais de atraso, sobre {formatCents(row.financed_cents)} parcelados nesta safra</span></td>)}
          </tr>)}</tbody>
        </table></div>}
    </section>

    {!error && <div className="ob-grid sf-kpis">
      <section className="ob-card"><span className="ob-label">Parcelado no período</span><span className="ob-big"><CountUp value={total.financed} format="brl" /></span><small className="ob-quiet">{total.sales} venda(s) em {rows.length} mês(es)</small></section>
      <section className="ob-card"><span className="ob-label">Pago até hoje</span><span className="ob-big">{pctText(total.paid, total.financed)}%</span><small className="ob-quiet">{formatCents(total.paid)}</small></section>
      <section className="ob-card"><span className="ob-label">Atraso de 30+ dias</span><span className="ob-big">{pctText(total.late30, total.financed)}%</span><small className="ob-quiet">{formatCents(total.late30)}</small></section>
      <section className="ob-card"><span className="ob-label">Atraso de 90+ dias</span><span className={`ob-big${total.late90 ? " sf-bad" : ""}`}>{pctText(total.late90, total.financed)}%</span><small className="ob-quiet">{formatCents(total.late90)}</small></section>
    </div>}
    <p className="page-footnote">Safras recentes ainda não tiveram tempo de atrasar 60 ou 90 dias; compare meses com a mesma idade.</p>
  </div>;
}
