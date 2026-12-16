import Link from "next/link";
import { AdminAlert, AdminEmpty, AdminHeading, AdminPagination, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatCents, formatDay } from "@/lib/ui/labels";

type FeeReview = { id: string; store_id: string; store_name: string; status: "open" | "paid"; reference_month: string; amount_cents: number; inactive_from: string; inactive_until: string | null };
const positivePage = (value?: string) => value && /^\d{1,5}$/.test(value) ? Math.max(1, Number(value)) : 1;

export default async function InactiveFeeReviewPage({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  const { client } = await requireOperatorPermission("finance");
  const page = positivePage((await searchParams).pagina);
  const { data, error } = await client.rpc("operator_inactive_monthly_fees", { p_page: page });
  const result = data as { count: number; items: FeeReview[] } | null;
  return <AdminScreen>
    <AdminHeading eyebrow="Financeiro · Mensalidades" title="Faturas durante inatividade" description="Confira mensalidades com vencimento enquanto a loja estava suspensa, segundo o histórico de situação." actions={<Link className="a2-button" href="/operador/mensalidades">Voltar às mensalidades</Link>} />
    <AdminPanel title="Conferência" description={result ? `${result.count} registro(s) encontrados.` : "Faturas e período de inatividade por loja."}>
      {error || !result ? <AdminAlert tone="danger">Não foi possível carregar a conferência de mensalidades.</AdminAlert> : result.items.length === 0 ? <AdminEmpty title="Nenhuma fatura neste resultado" /> : <AdminTable label="Mensalidades durante períodos de inatividade"><thead><tr><th>Loja</th><th>Mês de referência</th><th>Período inativo</th><th>Valor</th><th>Situação</th></tr></thead><tbody>{result.items.map((row) => <tr key={row.id}>
        <td><Link className="a2-text-link" href={`/operador/mensalidades?filtro=todas&loja=${row.store_id}`}>{row.store_name}</Link></td><td>{formatDay(row.reference_month)}</td>
        <td>{formatDay(row.inactive_from)}{row.inactive_until ? ` · até ${formatDay(row.inactive_until)}` : " · em andamento"}</td><td>{formatCents(Number(row.amount_cents))}</td><td>{row.status === "paid" ? "Paga" : "Em aberto"}</td>
      </tr>)}</tbody></AdminTable>}
      {result && <AdminPagination page={page} count={Number(result.count)} pageSize={40} href={(next) => `/operador/mensalidades/revisao?pagina=${next}`} label="Páginas das mensalidades em revisão" />}
    </AdminPanel>
  </AdminScreen>;
}
