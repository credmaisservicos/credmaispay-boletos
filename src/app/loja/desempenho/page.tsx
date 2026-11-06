import Link from "next/link";
import { redirect } from "next/navigation";
import { Target, Trophy } from "lucide-react";
import { deleteGoal } from "@/app/actions/store-edits";
import { saveGoal } from "@/app/actions/store-tools";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireStore } from "@/lib/store/context";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";

type Row = { user_id: string; email: string; role: string; applications: number; approved: number; rejected: number; sales: number; sales_cents: number };
/** The part before the @: staff accounts have no name field. */
const personName = (email: string) => email.includes("@") ? email.split("@")[0] : email;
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
export default async function StoreTeamPerformancePage({ searchParams }: { searchParams: Promise<{ periodo?: string; meta?: string; erro?: string }> }) {
  const { client, membership } = await requireStore();
  if (membership.role !== "store_admin") redirect("/loja");
  const params = await searchParams;
  const period = PERIODS.find((item) => item.key === params.periodo)?.key ?? "mes";
  const [from, to] = range(period);
  const [{ data, error }, { data: insights }] = await Promise.all([
    client.rpc("store_team_performance", { p_from: from, p_to: to }),
    client.rpc("store_insights", { p_days: 30 }),
  ]);
  const rows = ((data ?? []) as Row[]).map((row) => ({ ...row, applications: Number(row.applications), approved: Number(row.approved), rejected: Number(row.rejected), sales: Number(row.sales), sales_cents: Number(row.sales_cents) }))
    .sort((a, b) => b.sales_cents - a.sales_cents || b.applications - a.applications);
  const total = rows.reduce((sum, row) => sum + row.sales_cents, 0);
  const goals = ((insights as { goals?: { user_id: string | null; target_cents: number; done_cents: number }[] } | null)?.goals ?? []);
  const goalOf = (userId: string | null) => goals.find((goal) => goal.user_id === userId);
  const pct = (goal?: { target_cents: number; done_cents: number }) => goal ? Math.min(100, Math.round(Number(goal.done_cents) / Number(goal.target_cents) * 100)) : 0;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Equipe</p><h1>Desempenho por vendedor</h1><p>Solicitações enviadas, aprovações e valor vendido por quem cadastrou a venda. Use como base para comissões.</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/loja/equipe">Voltar para a equipe</Link></div></div>
    {params.meta && <div className="info-banner" role="status">{params.meta === "removida" ? "Meta removida." : "Meta salva."}</div>}
    {params.erro && <div className="form-error mb-4" role="alert">{params.erro === "remover" ? "Não foi possível remover a meta." : "Informe uma meta em reais maior que zero."}</div>}
    <section className="detail-card mb-3">
      <div className="form-panel-heading"><span className="form-step"><Target size={15} /></span><div><h2>Metas do mês</h2><p>Valor vendido no crediário neste mês. Defina a meta da loja e de cada vendedor.</p></div></div>
      <ul className="goal-list">
        {[{ user_id: null as string | null, email: "Loja (total)" }, ...rows.map((row) => ({ user_id: row.user_id as string | null, email: row.email }))].map((person) => {
          const goal = goalOf(person.user_id);
          return <li key={person.user_id ?? "loja"}>
            <div className="goal-head"><strong>{person.user_id ? personName(person.email) : person.email}</strong><span>{goal ? `${formatCents(Number(goal.done_cents))} de ${formatCents(Number(goal.target_cents))} · ${pct(goal)}%` : "sem meta"}</span></div>
            <div className="progress-line"><span style={{ width: `${pct(goal)}%` }} /></div>
            <form action={saveGoal} className="goal-form">{person.user_id && <input type="hidden" name="user_id" value={person.user_id} />}<input name="target" inputMode="decimal" placeholder="Meta em R$" defaultValue={goal ? (Number(goal.target_cents) / 100).toFixed(2).replace(".", ",") : ""} /><button className="button-secondary" type="submit">Salvar</button></form>
            {goal && <details className="mt-1"><summary className="table-link cursor-pointer disclosure-button">Remover meta</summary><form action={deleteGoal} className="mt-1">{person.user_id && <input type="hidden" name="user_id" value={person.user_id} />}<button className="table-link" type="submit">Confirmar exclusão</button></form></details>}
          </li>;
        })}
      </ul>
    </section>
    <FilterChips active={period} items={PERIODS.map((item) => ({ key: item.key, label: item.label, href: `/loja/desempenho?periodo=${item.key}` }))} />
    {error && <ErrorNote>Não foi possível carregar o desempenho.</ErrorNote>}
    <section className="panel">
      <div className="panel-header"><div><h2>Ranking</h2><p>{from.split("-").reverse().join("/")} a {to.split("-").reverse().join("/")} · total vendido {formatCents(total)}</p></div></div>
      {rows.length === 0 && !error && <p className="empty-state">Nenhuma solicitação enviada neste período. Os vendedores aparecem aqui assim que enviarem pedidos.</p>}
      {rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[640px]"><thead><tr><th>Vendedor</th><th>Enviadas</th><th>Aprovadas</th><th>Recusadas</th><th>Taxa de aprovação</th><th>Vendas</th><th>Valor vendido</th></tr></thead><tbody>
        {rows.map((row, index) => <tr key={row.user_id}>
          <td><strong title={row.email}>{index === 0 && row.sales_cents > 0 ? <Trophy size={13} className="mr-1 inline text-[#c58a00]" /> : null}{personName(row.email)}</strong><small>{row.role === "store_admin" ? "Responsável" : "Funcionário"}</small><small className="md:!hidden"><strong>{formatCents(row.sales_cents)}</strong> · {row.sales} venda(s)</small></td>
          <td>{row.applications}</td><td>{row.approved}</td><td>{row.rejected}</td>
          <td>{row.approved + row.rejected ? `${Math.round(row.approved / (row.approved + row.rejected) * 100)}%` : "—"}</td>
          <td>{row.sales}</td><td className="font-bold">{formatCents(row.sales_cents)}</td>
        </tr>)}
      </tbody></table></div>}
    </section>
  </div>;
}
