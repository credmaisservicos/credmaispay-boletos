import Link from "next/link";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { ErrorNote } from "@/components/ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatCents, formatDay } from "@/lib/ui/labels";

type FeeReview = { id: string; store_id: string; store_name: string; status: "open" | "paid"; reference_month: string;
  amount_cents: number; inactive_from: string; inactive_until: string | null };

export default async function InactiveFeeReviewPage({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  const { client } = await requireOperatorPermission("finance");
  const page = positivePage((await searchParams).pagina);
  const { data, error } = await client.rpc("operator_inactive_monthly_fees", { p_page: page });
  const result = data as { count: number; items: FeeReview[] } | null;
  return <main className="page-content ob-page">
    <header className="ob-hello">
      <div><h1>Mensalidades do período de inatividade</h1>
        <p>Confira faturas com vencimento no período em que a loja estava suspensa, conforme o histórico de situação.</p></div>
      <Link className="ob-btn" href="/operador/mensalidades">Voltar às mensalidades</Link>
    </header>
    {error || !result ? <ErrorNote retry>Não foi possível carregar a conferência de mensalidades.</ErrorNote> :
      <section className="ob-card">
        {result.items.length ? <div className="overflow-x-auto">
          <table className="data-table min-w-[640px]">
            <thead><tr><th scope="col">Loja</th><th scope="col">Vencimento</th><th scope="col">Inatividade</th><th scope="col">Valor</th><th scope="col">Situação</th></tr></thead>
            <tbody>{result.items.map(row => <tr key={row.id}>
              <td><Link className="table-link" href={`/operador/mensalidades?filtro=todas&loja=${row.store_id}`}>{row.store_name}</Link></td>
              <td>{formatDay(row.reference_month)}</td>
              <td>{formatDay(row.inactive_from)}{row.inactive_until ? ` · até ${formatDay(row.inactive_until)}` : " · em andamento"}</td>
              <td>{formatCents(Number(row.amount_cents))}</td>
              <td>{row.status === "paid" ? "Paga" : "Em aberto"}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p className="ob-ghost">Nenhuma fatura nesta página.</p>}
        <ListPagination page={page} count={Number(result.count)} pageSize={40} href={next => `/operador/mensalidades/revisao?pagina=${next}`} />
      </section>}
  </main>;
}
