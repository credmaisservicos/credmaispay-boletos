import Link from "next/link";
import { redirect } from "next/navigation";
import { Trophy } from "lucide-react";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireStore } from "@/lib/store/context";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";

type Row = { user_id: string; email: string; role: string; applications: number; approved: number; rejected: number; sales: number; sales_cents: number };
const PERIODS = [
  { key: "mes", label: "Este mês" }, { key: "30", label: "30 dias" }, { key: "90", label: "90 dias" }, { key: "anterior", label: "Mês passado" },
];

function range(key: string) {
  const today = todayInBrazil();
  const [year, month] = today.split("-").map(Number);
  const pad = (value: number) => String(value).padStart(2, "0");
  if (key === "30") return [todayInBrazil(-29), today];
  if (key === "90") return [todayInBrazil(-89), today];
  if (key === "anterior") {
    const previous = month === 1 ? [year - 1, 12] : [year, month - 1];
    const last = new Date(Date.UTC(previous[0], previous[1], 0)).getUTCDate();
    return [`${previous[0]}-${pad(previous[1])}-01`, `${previous[0]}-${pad(previous[1])}-${pad(last)}`];
  }
  return [`${year}-${pad(month)}-01`, today];
}

/** Results per seller: who sent applications, approvals and the value sold (base for commissions). */
export default async function StoreTeamPerformancePage({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  const { client, membership } = await requireStore();
  if (membership.role !== "store_admin") redirect("/loja");
  const params = await searchParams;
  const period = PERIODS.find((item) => item.key === params.periodo)?.key ?? "mes";
  const [from, to] = range(period);
  const { data, error } = await client.rpc("store_team_performance", { p_from: from, p_to: to });
  const rows = ((data ?? []) as Row[]).map((row) => ({ ...row, applications: Number(row.applications), approved: Number(row.approved), rejected: Number(row.rejected), sales: Number(row.sales), sales_cents: Number(row.sales_cents) }))
    .sort((a, b) => b.sales_cents - a.sales_cents || b.applications - a.applications);
  const total = rows.reduce((sum, row) => sum + row.sales_cents, 0);

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Equipe</p><h1>Desempenho por vendedor</h1><p>Solicitações enviadas, aprovações e valor vendido por quem cadastrou a venda. Use como base para comissões.</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/loja/equipe">Voltar para a equipe</Link></div></div>
    <FilterChips active={period} items={PERIODS.map((item) => ({ key: item.key, label: item.label, href: `/loja/desempenho?periodo=${item.key}` }))} />
    {error && <ErrorNote>Não foi possível carregar o desempenho.</ErrorNote>}
    <section className="panel">
      <div className="panel-header"><div><h2>Ranking</h2><p>{from.split("-").reverse().join("/")} a {to.split("-").reverse().join("/")} · total vendido {formatCents(total)}</p></div></div>
      <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[640px]"><thead><tr><th>Vendedor</th><th>Enviadas</th><th>Aprovadas</th><th>Recusadas</th><th>Taxa de aprovação</th><th>Vendas</th><th>Valor vendido</th></tr></thead><tbody>
        {rows.map((row, index) => <tr key={row.user_id}>
          <td><strong>{index === 0 && row.sales_cents > 0 ? <Trophy size={13} className="mr-1 inline text-[#c58a00]" /> : null}{row.email}</strong><small>{row.role === "store_admin" ? "Responsável" : "Funcionário"}</small></td>
          <td>{row.applications}</td><td>{row.approved}</td><td>{row.rejected}</td>
          <td>{row.approved + row.rejected ? `${Math.round(row.approved / (row.approved + row.rejected) * 100)}%` : "—"}</td>
          <td>{row.sales}</td><td className="font-bold">{formatCents(row.sales_cents)}</td>
        </tr>)}
      </tbody></table></div>
    </section>
  </div>;
}
