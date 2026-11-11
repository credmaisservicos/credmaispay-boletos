import Link from "next/link";
import { Gift } from "lucide-react";
import { setReferralStatus } from "@/app/actions/referrals";
import { ErrorNote, FilterChips } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatCpf, formatDateTime } from "@/lib/ui/labels";

type Referral = {
  id: string; status: string; code: string; created_at: string; qualified_at: string | null; rewarded_at: string | null; cancelled_at: string | null; note: string | null;
  referrer_cpf: string; referrer_name: string; referred_name: string; store_id: string; store: string; application_id: string | null; rewarded_by: string | null;
};
type Result = { counts: Record<string, number>; total: number; rows: Referral[] };

const STATUS: Record<string, { label: string; tone: string }> = {
  pendente: { label: "Ficha enviada", tone: "status-pending" }, qualificada: { label: "Comprou: dar benefício", tone: "status-review" },
  recompensada: { label: "Benefício concedido", tone: "status-approved" }, cancelada: { label: "Cancelada", tone: "status-cancelled" },
};
const FILTERS = ["qualificada", "pendente", "recompensada", "cancelada", "todas"] as const;
const PAGE = 50;

/** "Indique e ganhe": referrals from the customer app, and the benefit the operator grants outside the system. */
export default async function OperatorReferralsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; pagina?: string; erro?: string; salvo?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const filter = FILTERS.find((item) => item === params.filtro) ?? "qualificada";
  const page = Math.max(1, Number(params.pagina) || 1);
  const { data, error } = await client.rpc("operator_referrals", { p_status: filter === "todas" ? null : filter, p_page: page });
  const result = (data ?? { counts: {}, total: 0, rows: [] }) as Result;
  const canGrant = operatorCan(membership.operator_role ?? "admin", "finance");
  const canConfigure = operatorCan(membership.operator_role ?? "admin", "admin");
  const hrefFor = (next: { filtro?: string; pagina?: number }) => `/operador/indicacoes?filtro=${next.filtro ?? filter}${next.pagina && next.pagina > 1 ? `&pagina=${next.pagina}` : ""}`;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Captação</p><h1>Indique e ganhe</h1><p>Clientes que indicaram amigos pelo app. A indicação vale quando o indicado faz a primeira compra no crediário; depois de dar o benefício, marque aqui. {canConfigure && <Link className="table-link action-control" href="/operador/configuracoes/indicacoes">Configurar</Link>}</p></div></div>
    {params.erro && <ErrorNote>Não foi possível atualizar a indicação. Só indicações que já viraram compra podem receber o benefício.</ErrorNote>}
    {params.salvo === "recompensada" && <div className="info-banner" role="status">Benefício marcado como concedido.</div>}
    {params.salvo === "cancelada" && <div className="info-banner" role="status">Indicação cancelada.</div>}
    <FilterChips active={filter} items={FILTERS.map((key) => ({ key, label: key === "todas" ? "Todas" : STATUS[key].label, href: hrefFor({ filtro: key }), count: key === "todas" ? undefined : Number(result.counts[key] ?? 0) }))} />
    <nav className="queue-flow" aria-label="Funil das indicações">
      <Link href={hrefFor({ filtro: "pendente" })} aria-current={filter === "pendente" ? "page" : undefined}><small>1. Indicados</small><strong>{Number(result.counts.pendente ?? 0)}</strong><span>esperando a primeira compra</span></Link>
      <Link href={hrefFor({ filtro: "qualificada" })} aria-current={filter === "qualificada" ? "page" : undefined} className={Number(result.counts.qualificada ?? 0) ? "is-hot" : undefined}><small>2. Viraram compra</small><strong>{Number(result.counts.qualificada ?? 0)}</strong><span>dê o benefício</span></Link>
      <Link href={hrefFor({ filtro: "recompensada" })} aria-current={filter === "recompensada" ? "page" : undefined}><small>3. Benefício dado</small><strong>{Number(result.counts.recompensada ?? 0)}</strong><span>ciclo concluído</span></Link>
      <Link href={hrefFor({ filtro: "cancelada" })} aria-current={filter === "cancelada" ? "page" : undefined}><small>Canceladas</small><strong>{Number(result.counts.cancelada ?? 0)}</strong><span>não contam</span></Link>
    </nav>
    {error && <ErrorNote retry>Não foi possível carregar as indicações.</ErrorNote>}
    {!error && result.rows.length === 0 && <div className="empty-state"><Gift size={20} /><p>Nenhuma indicação neste filtro.</p></div>}
    {result.rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[960px]">
      <thead><tr><th>Quem indicou</th><th>Indicado</th><th>Loja</th><th>Situação</th><th>Datas</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
      <tbody>{result.rows.map((row) => {
        const status = STATUS[row.status] ?? { label: row.status, tone: "status-review" };
        return <tr key={row.id}>
          <td><strong className="row-title">{row.referrer_name}</strong><small>CPF {formatCpf(row.referrer_cpf)} · código {row.code}</small></td>
          <td>{row.application_id ? <Link className="row-title" href={`/operador/solicitacoes/${row.application_id}`}>{row.referred_name}</Link> : <strong>{row.referred_name}</strong>}</td>
          <td><Link className="table-link" href={`/operador/lojas/${row.store_id}`}>{row.store}</Link></td>
          <td><span className={`status-pill ${status.tone}`}>{status.label}</span>{row.note && <small>{row.note}</small>}</td>
          <td className="text-muted"><small>Ficha {formatDateTime(row.created_at)}</small>{row.qualified_at && <small>Compra {formatDateTime(row.qualified_at)}</small>}{row.rewarded_at && <small>Benefício {formatDateTime(row.rewarded_at)}{row.rewarded_by ? ` por ${row.rewarded_by}` : ""}</small>}{row.cancelled_at && <small>Cancelada {formatDateTime(row.cancelled_at)}</small>}</td>
          <td>{canGrant && (row.status === "qualificada" || row.status === "pendente") && <details><summary className="button-secondary cursor-pointer">{row.status === "qualificada" ? "Marcar benefício concedido" : "Cancelar"}</summary>
            <form action={setReferralStatus} className="mt-2 grid gap-2">
              <input type="hidden" name="id" value={row.id} /><input type="hidden" name="filtro" value={filter} />
              <input name="note" maxLength={300} placeholder="Observação (opcional)" aria-label="Observação" />
              {row.status === "qualificada" && <button className="button-primary" type="submit" name="status" value="recompensada">Confirmar: benefício dado a {row.referrer_name.split(" ")[0]}</button>}
              <button className="button-secondary" type="submit" name="status" value="cancelada">Cancelar indicação</button>
            </form></details>}</td>
        </tr>;
      })}</tbody>
    </table></div>}
    <ListPagination page={page} count={Number(result.total)} pageSize={PAGE} href={(n) => hrefFor({ pagina: n })} label="Páginas" />
  </div>;
}
