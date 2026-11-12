import { MonthBars } from "@/components/month-bars";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { formatCents } from "@/lib/ui/labels";

type Row = { month: string; sales: number; financed_cents: number; late30_cents: number; late60_cents: number; late90_cents: number; paid_cents: number };
const pct = (part: number, total: number) => total ? Math.round(part / total * 1000) / 10 : 0;
// Printed with a decimal comma (pt-BR); pct() stays numeric for the color scale and the chart.
const pctText = (part: number, total: number) => String(pct(part, total)).replace(".", ",");

/** Vintage: of what each month sold, how much got 30/60/90+ days late (now or when it was paid). */
export default async function VintagePage({ searchParams }: { searchParams: Promise<{ loja?: string }> }) {
  const { client } = await requireOperator();
  const store = (await searchParams).loja;
  const storeId = store && /^[0-9a-f-]{36}$/i.test(store) ? store : null;
  const [{ data, error }, { data: stores }] = await Promise.all([
    client.rpc("vintage_report", { p_store_id: storeId }),
    client.from("stores").select("id, name").eq("active", true).not("slug", "like", "loja-teste-qa-%").order("name").limit(500),
  ]);
  const rows = ((data ?? []) as Row[]).map((row) => ({ ...row, sales: Number(row.sales), financed_cents: Number(row.financed_cents), late30_cents: Number(row.late30_cents), late60_cents: Number(row.late60_cents), late90_cents: Number(row.late90_cents), paid_cents: Number(row.paid_cents) }));
  const tone = (value: number) => value >= 10 ? "is-bad" : value >= 5 ? "is-warn" : "";
  const month = (value: string) => new Intl.DateTimeFormat("pt-BR", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`));

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Resultados</p><h1>Inadimplência por safra</h1><p>Para cada mês de venda: quanto das parcelas atrasou 30, 60 ou 90 dias ou mais (em aberto hoje ou pagas com atraso).</p></div>
      <form method="get" className="inline-actions"><select name="loja" defaultValue={storeId ?? ""} aria-label="Loja"><option value="">Todas as lojas</option>{(stores ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><button className="button-secondary" type="submit">Filtrar</button></form></div>
    {error && <ErrorNote>Não foi possível calcular as safras.</ErrorNote>}
    {!error && rows.length === 0 && <p className="empty-state">Nenhuma venda nos últimos 18 meses.</p>}
    {rows.length > 0 && <section className="panel p-4"><MonthBars title="Atraso de 30+ dias por safra" caption="% do parcelado de cada mês de venda que atrasou 30 dias ou mais" points={[...rows].reverse().map((row) => { const value = pct(row.late30_cents, row.financed_cents); return { key: row.month, label: new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${row.month}T12:00:00Z`)).replace(".", ""), value, display: `${String(value).replace(".", ",")}% (${formatCents(row.late30_cents)})` }; })} /></section>}
    {rows.length > 0 && <section className="panel"><div className="overflow-x-auto px-3 pb-3"><table className="data-table vintage-table min-w-[720px]">
      <thead><tr><th>Mês da venda</th><th>Vendas</th><th>Parcelado</th><th>Pago</th><th>30+ dias</th><th>60+ dias</th><th>90+ dias</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.month}>
        <td className="first-letter:uppercase">{month(row.month)}<small className="md:!hidden !normal-case">{row.sales} venda(s) · 30+ dias {pctText(row.late30_cents, row.financed_cents)}% · 90+ dias {pctText(row.late90_cents, row.financed_cents)}%</small></td><td>{row.sales}</td><td>{formatCents(row.financed_cents)}</td>
        <td>{pctText(row.paid_cents, row.financed_cents)}%</td>
        {[row.late30_cents, row.late60_cents, row.late90_cents].map((value, index) => <td key={index} className="heat-cell" style={{ ["--heat" as string]: Math.min(1, pct(value, row.financed_cents) / 15) }}><span className={`vintage-cell ${tone(pct(value, row.financed_cents))}`}>{pctText(value, row.financed_cents)}%</span><small>{formatCents(value)}</small></td>)}
      </tr>)}</tbody>
    </table></div></section>}
    <p className="page-footnote">Safras recentes ainda não tiveram tempo de atrasar 60 ou 90 dias; compare meses com a mesma idade.</p>
  </div>;
}
