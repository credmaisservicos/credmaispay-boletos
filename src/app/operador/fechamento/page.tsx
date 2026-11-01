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
  const { data, error } = await client.rpc("monthly_closing", { p_month: `${month}-01` });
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
    <p className="page-footnote">Valores pelo dia em que o pagamento foi registrado (horário de Brasília). Resultado bruto = recebido dos clientes − repasses gerados às lojas + mensalidades; não inclui impostos nem tarifas bancárias.</p>
  </div>;
}
