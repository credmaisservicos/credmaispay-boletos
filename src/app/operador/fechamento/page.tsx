import { Download } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { closingLines, type Closing } from "@/lib/operator/closing";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";

/** Monthly closing for the accountant: what came in, what went to stores, fees and delinquency. */
export default async function MonthlyClosingPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { client } = await requireOperator();
  const current = todayInBrazil().slice(0, 7);
  const requested = (await searchParams).mes;
  const month = requested && /^\d{4}-\d{2}$/.test(requested) ? requested : current;
  const [{ data, error }, { data: byStore }] = await Promise.all([client.rpc("monthly_closing", { p_month: `${month}-01` }), client.rpc("monthly_closing_by_store", { p_month: `${month}-01` })]);
  const closing = data as Closing | null;
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Financeiro</p><h1>Fechamento de {label}</h1><p>Entradas e saídas do mês para conferência e para o contador.</p></div>
      <div className="inline-actions">
        <form method="get" className="inline-actions"><input type="month" name="mes" defaultValue={month} max={current} className="month-input" /><button className="button-secondary" type="submit">Ver mês</button></form>
        <a className="button-secondary" href={`/operador/fechamento/exportar?mes=${month}`}><Download size={14} /> Exportar CSV</a>
      </div></div>
    {error || !closing ? <ErrorNote>{error?.code === "42501" ? "O fechamento é do financeiro ou do administrador." : "Não foi possível calcular o fechamento."}</ErrorNote>
      : <section className="panel"><table className="closing-table"><tbody>
        {closingLines(closing).map(([name, cents, note]) => <tr key={name} className={name.startsWith("  ") ? "is-sub" : name.startsWith("Resultado") || name.startsWith("Total") ? "is-total" : ""}>
          <th scope="row">{name.trim()}</th><td className={cents < 0 ? "is-negative" : ""}>{formatCents(cents)}</td><td><small>{note ?? ""}</small></td>
        </tr>)}
      </tbody></table></section>}
    {((byStore ?? []) as { store_id: string; name: string; received_cents: number; payouts_cents: number; commission_cents: number; fees_cents: number; result_cents: number }[]).length > 0 && <section className="panel mt-3">
      <div className="panel-header"><div><h2>Resultado por loja</h2><p>Recebido, repassado, comissão e mensalidade de cada loja no mês</p></div></div>
      <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[720px]"><thead><tr><th>Loja</th><th>Recebido</th><th>Repasses</th><th>Comissão</th><th>Mensalidades</th><th>Resultado</th></tr></thead><tbody>
        {((byStore ?? []) as { store_id: string; name: string; received_cents: number; payouts_cents: number; commission_cents: number; fees_cents: number; result_cents: number }[]).map((row) => <tr key={row.store_id}><td>{row.name}</td><td>{formatCents(Number(row.received_cents))}</td><td>{formatCents(Number(row.payouts_cents))}</td><td>{formatCents(Number(row.commission_cents))}</td><td>{formatCents(Number(row.fees_cents))}</td><td className="font-bold">{formatCents(Number(row.result_cents))}</td></tr>)}
      </tbody></table></div></section>}
    <p className="page-footnote">Valores pelo dia em que o pagamento foi registrado (horário de Brasília). Resultado bruto = recebido dos clientes − repasses gerados às lojas + mensalidades; não inclui impostos nem tarifas bancárias.</p>
  </div>;
}
