import Link from "next/link";
import { ActionMenu } from "@/components/action-menu";
import { FinancialForm } from "@/components/billing/financial-form";
import { ReconciliationActions, RESOLUTION_LABELS } from "@/components/billing/reconciliation-actions";
import { reopenReconciliation } from "@/app/actions/financial-management";
import { CheckCircle2, Download, RotateCcw } from "lucide-react";
import { retryStorePayout } from "@/app/actions/payments";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { reconciliationAge } from "@/lib/operator/finance-view";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { RECONCILIATION_KINDS, RECONCILIATION_KIND_KEYS, isReconciliationKind, outcomeLabel, type ReconciliationRow } from "@/lib/operator/reconciliation";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import "./conciliacao.css";

const clock = () => Date.now();
const ERRORS: Record<string, string> = {
  permissao: "Só o financeiro ou um administrador marca exceções como conferidas.",
  nota: "Escreva o que foi feito (de 3 a 500 caracteres).",
  sumiu: "Este item não está mais em aberto. A lista foi atualizada.",
  conferir: "Não foi possível registrar a conferência. Tente de novo.",
  reconsulta: "Não foi possível reconsultar a antecipação. Tente de novo em instantes.",
};
// Exceptions that hold a customer's money come first in the inbox.
const CUSTOMER_MONEY = ["duplicate_payment", "unknown_charge", "payment_problem"];
const COLUMNS = [{ key: "recente", title: "Até 2 dias" }, { key: "semana", title: "De 3 a 7 dias" }, { key: "antigo", title: "Mais de 7 dias" }] as const;

/** Money exceptions as an inbox: the most urgent one in highlight, the rest in columns by waiting time, and the history of reviews. */
export default async function OperatorReconciliationPage({ searchParams }: { searchParams: Promise<{ tipo?: string; conferido?: string; erro?: string; historico?: string; pagina?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canFinance = operatorCan(membership.operator_role ?? "admin", "finance");
  const kind = isReconciliationKind(params.tipo) ? params.tipo : null;
  const history = params.historico === "1";
  const requestedPage = typeof params.pagina === "string" && /^\d{1,7}$/.test(params.pagina) ? Math.max(1, Math.min(1000000, Number(params.pagina))) : 1;
  const [{ data: summary, error: summaryError }, { data, error }] = await Promise.all([
    client.rpc("operator_reconciliation_summary"),
    history ? Promise.resolve({ data: null, error: null }) : client.rpc("operator_reconciliation_page", { p_kind: kind, p_page: requestedPage }),
  ]);
  const totals = new Map(((summary ?? []) as { kind: string; item_count: number; amount_cents: number }[]).map((row) => [row.kind, { count: Number(row.item_count), amount: Number(row.amount_cents) }]));
  const open = RECONCILIATION_KIND_KEYS.reduce((sum, key) => sum + (totals.get(key)?.count ?? 0), 0);
  const result = data as { items: ReconciliationRow[]; count: number; page: number; page_size: number } | null;
  const rows = result?.items ?? [];
  const unavailable = Boolean(error || (!history && !result));
  const page = history ? requestedPage : result?.page ?? requestedPage;
  const pageHref = (next: number) => `/operador/conciliacao?${new URLSearchParams({ ...(kind ? { tipo: kind } : {}), pagina: String(next) })}`;
  const { data: reviews, error: historyError } = history
    ? await client.from("reconciliation_reviews").select("id, kind, ref, note, reviewed_by, created_at, reopened_at, reopened_by, reopen_reason, resolution_type, evidence, payment_outcome").order("created_at", { ascending: false }).order("id").range((page - 1) * 100, page * 100)
    : { data: null, error: null };
  // Reviewers are shown by e-mail (same RPC as the audit page); the id is the fallback.
  const { data: team } = history ? await client.rpc("operator_team") : { data: null };
  const emailById = new Map(((team ?? []) as { user_id: string; email: string }[]).map((member) => [member.user_id, member.email]));
  const who = (id: string) => emailById.get(id) ?? id;
  const totalCents = RECONCILIATION_KIND_KEYS.reduce((sum, key) => sum + (totals.get(key)?.amount ?? 0), 0);
  const now = clock();
  const urgent = rows.find((row) => CUSTOMER_MONEY.includes(row.kind)) ?? rows[0];
  const others = rows.filter((row) => row !== urgent);
  const lanes = COLUMNS.map((column) => ({ ...column, items: others.filter((row) => reconciliationAge(row.happened_at, now) === column.key) }));

  // One item of the inbox: what it is, where it came from, how much, and the actions.
  const card = (row: ReconciliationRow) => <>
    <div className="cc-item-top"><strong>{RECONCILIATION_KINDS[row.kind]?.label ?? row.kind}</strong><time>{row.happened_at ? formatDateTime(row.happened_at) : "Sem data"}</time></div>
    <div className="cc-amount">{row.amount_cents ? formatCents(Number(row.amount_cents)) : "—"}</div>
    <small>{row.store_id ? <Link className="row-title" href={`/operador/lojas/${row.store_id}`}>{row.store_name ?? "Loja"}</Link> : "Loja não identificada"} · <code className="recon-ref">{row.charge_id ?? row.ref}</code></small>
    <small>{row.kind === "payout_stuck" ? (row.outcome ? `Último erro: ${row.outcome}` : "Aguardando o banco") : row.outcome === "amount_below_charge" ? "Valor abaixo da cobrança emitida" : outcomeLabel(row.outcome)}{row.kind !== "payout_stuck" && !row.charge_id && row.kind !== "payout_event" ? " · evento anterior à conciliação (sem cobrança gravada)" : ""}</small>
    <div className="cc-acts">{row.kind === "payout_stuck" && canFinance
      ? <form action={retryStorePayout}><input type="hidden" name="payout_id" value={row.ref} /><input type="hidden" name="return_to" value="conciliacao" /><button className="ob-btn" type="submit"><RotateCcw size={13} aria-hidden="true" /> Reconsultar</button></form>
      : canFinance
        ? <ReconciliationActions row={row} />
        : <small className="text-muted">Financeiro confere</small>}</div>
  </>;

  return <div className="page-content ob-page cc-page">
    <header className="ob-hello">
      <h1>Conciliação</h1>
      <div className="ob-acts">
        <Link className="ob-btn" href="/operador/conciliacao" aria-current={!history ? "page" : undefined}>Em aberto</Link>
        <Link className="ob-btn" href="/operador/conciliacao?historico=1" aria-current={history ? "page" : undefined}>Histórico</Link>
        <ActionMenu label="Mais opções" title="Conciliação">
          <a className="button-secondary" href={"/operador/conciliacao/exportar" + (kind ? "?tipo=" + kind : "")}><Download size={14} aria-hidden="true" /> Exportar exceções (CSV)</a>
        </ActionMenu>
      </div>
    </header>
    {params.conferido && <div className="info-banner" role="status">Conferência registrada na auditoria. O item saiu da lista.</div>}
    {params.erro && <ErrorNote>{ERRORS[params.erro] ?? ERRORS.conferir}</ErrorNote>}
    {(summaryError || unavailable) && <ErrorNote retry>Não foi possível carregar a conciliação. Atualize a página.</ErrorNote>}

    {history ? <section className="ob-card">
      <div className="ob-head"><div><h2>Histórico de conferências</h2><p>Até 100 por página. Reabrir mantém a conferência anterior e volta a mostrar a exceção se ainda houver pendência na origem.</p></div></div>
      {historyError && <ErrorNote retry>Não foi possível carregar o histórico de conferências.</ErrorNote>}
      {!historyError && !reviews?.length && <p className="ob-ghost">Nenhuma conferência nesta página.</p>}
      {!!reviews?.length && <div className="cc-scroll"><table className="cc-table"><thead><tr><th>Conferência</th><th>Referência</th><th>Registro</th><th>Situação</th><th><span className="screen-reader-only">Ações</span></th></tr></thead><tbody>
        {reviews.slice(0, 100).map((review) => <tr key={review.id}>
          <td>{formatDateTime(review.created_at)}<small>Responsável: {who(review.reviewed_by)}</small></td>
          <td>{review.kind === "payment" ? "Pagamento" : "Antecipação"}<small><code>{review.ref}</code></small></td>
          <td><strong className="block">{RESOLUTION_LABELS[review.resolution_type] ?? "Conferência anterior"}</strong>{review.note}{review.evidence && <small>Evidência: {review.evidence}</small>}</td>
          <td>{review.reopened_at ? <>Reaberta em {formatDateTime(review.reopened_at)}<small>{review.reopen_reason}</small><small>Responsável: {who(review.reopened_by)}</small></> : review.resolution_type === "linked" || review.resolution_type === "reprocessed" ? "Pagamento baixado" : "Conferência encerrada"}</td>
          <td>{canFinance && !review.reopened_at && <ActionMenu><FinancialForm action={reopenReconciliation} hidden={{ id: review.id }} label="Reabrir conferência" warning="A conferência fica preservada neste histórico. A exceção volta à lista quando continuar pendente na origem. Não faz devolução, crédito nem baixa." confirmLabel="Confirmo que esta conferência foi encerrada por engano" /></ActionMenu>}</td>
        </tr>)}
      </tbody></table></div>}
      <nav className="ob-acts" aria-label="Páginas do histórico">{page > 1 && <Link className="ob-btn" href={`/operador/conciliacao?historico=1&pagina=${page - 1}`}>Anterior</Link>}{(reviews?.length ?? 0) > 100 && <Link className="ob-btn" href={`/operador/conciliacao?historico=1&pagina=${page + 1}`}>Próxima</Link>}</nav>
    </section> : <section className="ob-card" aria-labelledby="cc-inbox-title">
      <div className="ob-head"><div><h2 id="cc-inbox-title">Exceções em aberto</h2>{!unavailable && result && <p>{result.count} {result.count === 1 ? "item" : "itens"}{!summaryError && !kind && open > 0 && " · " + formatCents(totalCents) + " em conferência"}</p>}</div></div>
      <form className="ob-list-tools" action="/operador/conciliacao" role="search" key={kind ?? "todas"}>
        <label className="ob-list-field" htmlFor="reconciliation-kind">Tipo de exceção
          <select id="reconciliation-kind" name="tipo" defaultValue={kind ?? ""}>
            <option value="">Todos os tipos{!summaryError && " (" + open + ")"}</option>
            {RECONCILIATION_KIND_KEYS.map((key) => <option key={key} value={key}>{RECONCILIATION_KINDS[key].label}{!summaryError && " (" + (totals.get(key)?.count ?? 0) + ")"}</option>)}
          </select>
        </label>
        <button className="ob-btn is-dark" type="submit">Aplicar</button>
      </form>
      {kind && <p className="ob-quiet">{RECONCILIATION_KINDS[kind].help}</p>}
      {!unavailable && result?.count === 0 && <div className="cc-empty"><CheckCircle2 size={26} aria-hidden="true" /><strong>Nada a conferir{kind ? " neste tipo" : ""}.</strong><span>{kind ? "Escolha outro tipo para conferir as demais exceções." : "Diferenças entre o banco e o sistema aparecem aqui."}</span><Link className="button-secondary" href="/operador/saude">Saúde do sistema</Link></div>}
      {urgent && <article className="cc-urgent" aria-label="Prioridade desta página">
        <span className="ob-chip is-on">Prioridade desta página</span>
        {card(urgent)}
      </article>}
      {others.length > 0 && <div className="ob-cols cc-lanes">{lanes.filter((lane) => lane.items.length > 0).map((lane) => <section key={lane.key} className="ob-col" aria-label={lane.title}>
        <header><span>{lane.title}</span><span>{lane.items.length}</span></header>
        <ul className="cc-items">{lane.items.map((row) => <li key={`${row.kind}-${row.ref}`} className="cc-item">{card(row)}</li>)}</ul>
      </section>)}</div>}
      {!unavailable && result && <ListPagination page={page} count={result.count} pageSize={100} href={pageHref} label="Páginas das exceções" />}
    </section>}
    <details className="ob-card ob-fold">
      <summary>Orientações de conferência</summary>
      <p className="ob-quiet">Confira a origem e o extrato. Vincular e reprocessar usam a confirmação original do banco e as regras de baixa, com proteção contra repetição. Para devoluções ou créditos efetuados fora do sistema, registre autoria, motivo e evidência. Consulte pagamentos em revisão antigos na <Link className="table-link" href="/operador/auditoria?tipo=payment.needs_review">auditoria</Link>.</p>
    </details>
  </div>;
}
