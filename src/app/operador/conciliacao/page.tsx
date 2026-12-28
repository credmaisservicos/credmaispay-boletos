import Link from "next/link";
import { AdminBar, AdminHeading, AdminMetric, AdminMetrics, AdminPagination, AdminPanel, AdminTable } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import {
  RECONCILIATION_KINDS,
  RECONCILIATION_KIND_KEYS,
  isReconciliationKind,
  outcomeLabel,
  reconciliationComparison,
  type ReconciliationRow,
} from "@/lib/operator/reconciliation";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import {
  OperatorReconciliationActions,
  OperatorRecoverStuckPayout,
  OperatorUncertainChargeActions,
} from "./operator-reconciliation-actions";

type Params = {
  tipo?: string;
  abrir?: string;
  alerta?: string;
  pagina?: string;
  historico?: string;
  conferido?: string;
  erro?: string;
  ref?: string;
  referencia?: string;
  resolucao?: string;
  situacao?: string;
};
const keyOf = (row: ReconciliationRow) => `${row.kind}:${row.ref}`;
const money = (value: number | null | undefined) => (value == null ? "Valor a confirmar" : formatCents(Number(value)));
const comparisonLabel = { matched: "Valores iguais", pending: "Pendente", divergent: "Divergente" } as const;

export default async function OperatorReconciliationPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canFinance = operatorCan(membership.operator_role, "finance");
  const showAll = params.tipo === "todas";
  const parsedKind = isReconciliationKind(params.tipo) ? params.tipo : null;
  const kind = showAll ? "__all__" : parsedKind;
  const history = params.historico === "1";
  const pageNo = Math.max(1, Number(params.pagina) || 1);
  if (history) {
    const reference = (params.referencia ?? params.ref ?? "").trim().slice(0, 120);
    let query = client
      .from("reconciliation_reviews")
      .select("id,kind,ref,note,reviewed_by,created_at,reopened_at,resolution_type", { count: "exact" });
    if (reference) query = query.eq("ref", reference);
    const historyKind =
      kind === "payout_event"
        ? "payout_event"
        : kind && ["duplicate_payment", "unknown_charge", "payment_problem"].includes(kind)
          ? "payment"
          : "";
    if (historyKind) query = query.eq("kind", historyKind);
    if (params.resolucao) query = query.eq("resolution_type", params.resolucao);
    if (params.situacao === "encerradas") query = query.is("reopened_at", null);
    if (params.situacao === "reabertas") query = query.not("reopened_at", "is", null);
    const result = await query
      .order("created_at", { ascending: false })
      .order("id")
      .range((pageNo - 1) * 100, pageNo * 100 - 1);
    const reviews = (result.data ?? []) as {
      id: string;
      kind: string;
      ref: string;
      created_at: string;
      resolution_type?: string | null;
      reopened_at?: string | null;
    }[];
    const href = (next: number) =>
      `/operador/conciliacao?historico=1&natureza=${encodeURIComponent(historyKind)}&referencia=${encodeURIComponent(reference)}&situacao=${encodeURIComponent(params.situacao ?? "")}&resolucao=${encodeURIComponent(params.resolucao ?? "")}&de=${encodeURIComponent((params as Params & { de?: string }).de ?? "")}&ate=${encodeURIComponent((params as Params & { ate?: string }).ate ?? "")}&pagina=${next}`;
    return (
      <>
        <AdminHeading
          title="Conciliação"
          description="Histórico de conferências e tratamentos financeiros."
          actions={
            <>
              <Link className="btn" href="/operador/conciliacao">
                Voltar à conciliação
              </Link>
            </>
          }
        />
        <AdminPanel className="is-flush">
          <AdminTable label="Conferências e tratamentos financeiros" scroll>
            <thead>
              <tr>
                <th>Conferência</th>
                <th>Referência</th>
                <th>Tratamento</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {reviews.map((review) => (
                <tr key={review.id}>
                  <td>{formatDateTime(review.created_at)}</td>
                  <td>
                    <code>{review.ref}</code>
                  </td>
                  <td>{review.resolution_type ?? "Conferência anterior"}</td>
                  <td>{review.reopened_at ? "Reaberta" : "Encerrada"}</td>
                </tr>
              ))}
            </tbody>
          </AdminTable>
          {!result.error && (
            <AdminPagination page={pageNo} count={result.count ?? 0} pageSize={100} href={href} label="Páginas do histórico" />
          )}
        </AdminPanel>
      </>
    );
  }
  const [{ data: summary, error: summaryError }, { data, error }] = await Promise.all([
    client.rpc("operator_reconciliation_summary"),
    client.rpc("operator_reconciliation_page", { p_kind: kind === "__all__" ? null : kind, p_page: pageNo }),
  ]);
  const totals = new Map(
    ((summary ?? []) as { kind: string; item_count: number; amount_cents: number }[]).map((row) => [
      row.kind,
      { count: Number(row.item_count), amount: Number(row.amount_cents) },
    ]),
  );
  const open = RECONCILIATION_KIND_KEYS.reduce((sum, key) => sum + (totals.get(key)?.count ?? 0), 0);
  const result = data as { items: ReconciliationRow[]; count: number; page: number } | null;
  const rows = result?.items ?? [];
  const alertText = (params.alerta ?? "").trim();
  const requested = params.abrir ?? (alertText.includes(":") ? alertText : "");
  const selected = rows.find((row) => keyOf(row) === requested) ?? rows.find((row) => requested.endsWith(`:${row.ref}`));
  const charge =
    selected?.charge_id && canFinance
      ? await client.from("bank_charge_history").select("amount_cents").eq("charge_id", selected.charge_id).maybeSingle()
      : null;
  const comparison = selected ? reconciliationComparison(charge?.data?.amount_cents, selected.amount_cents) : null;
  const totalAmount = RECONCILIATION_KIND_KEYS.reduce((sum, key) => sum + (totals.get(key)?.amount ?? 0), 0);
  const searchRows =
    alertText && !selected
      ? rows.filter((row) =>
          `${keyOf(row)} ${row.ref} ${row.charge_id ?? ""} ${row.amount_cents ?? ""} ${row.store_name ?? ""}`
            .toLocaleLowerCase()
            .includes(alertText.toLocaleLowerCase()),
        )
      : rows;
  const tableRows = searchRows.filter((row) => kind === "__all__" || !kind || row.kind === kind);
  const pageHref = (next: number) =>
    `/operador/conciliacao?${new URLSearchParams({ ...(showAll ? { tipo: "todas" } : kind ? { tipo: kind } : {}), pagina: String(next) })}`;
  const title = (row: ReconciliationRow) =>
    row.kind === "payment_problem" && (row.outcome?.startsWith("amount_below_") || row.outcome?.startsWith("amount_above_"))
      ? "Divergência de valor"
      : row.outcome === "asaas:PAYMENT_REFUNDED"
        ? "Estorno"
        : row.outcome === "asaas:PAYMENT_CHARGEBACK_REQUESTED"
          ? "Contestação"
          : (RECONCILIATION_KINDS[row.kind]?.label ?? row.kind);
  const feedback = params.conferido
    ? "Conciliação registrada com sucesso."
    : params.erro
      ? "Não foi possível concluir a conciliação. Confira os dados e tente novamente."
      : null;
  return (
    <>
      <AdminHeading
        title="Conciliação"
        description="O que caiu no Asaas e ainda não bateu com uma parcela do sistema. Vincule, dê baixa ou registre o tratamento."
        actions={
          <>
            <details className="op-menu">
              <summary className="btn">Mais</summary>
              <div className="menu">
                <Link href="/operador/conciliacao/exportar">Exportar CSV</Link>
                <Link href="/operador/conciliacao/asaas">Avisos do Asaas</Link>
                <Link href="/operador/conciliacao?historico=1">Histórico</Link>
              </div>
            </details>
          </>
        }
      />
      {feedback && (
        <div className={`alert ${params.erro ? "danger" : "success"}`} role="status">
          {feedback}
        </div>
      )}
      <AdminMetrics>
        <AdminMetric label="Esperando conciliação" value={summaryError ? "—" : open} hint="movimentações sem bater com o sistema" />
        <AdminMetric
          label="Valor sem vínculo"
          value={summaryError ? "Indisponível" : formatCents(totalAmount)}
          hint="somando os itens pendentes"
        />
        <AdminMetric
          label="Divergências"
          value={summaryError ? "—" : (totals.get("payment_problem")?.count ?? 0)}
          hint="valor diferente do esperado"
        />
      </AdminMetrics>
      <AdminPanel className="is-flush">
        <AdminBar>
          <nav className="tabs">
            <Link className={`tab${!kind ? " active" : ""}`} href="/operador/conciliacao">
              Pendentes <span className="t-count">{summaryError ? "—" : open}</span>
            </Link>
            <Link className={`tab${showAll ? " active" : ""}`} href="/operador/conciliacao?tipo=todas">
              Todas as movimentações
            </Link>
          </nav>
          <span style={{ flex: 1 }} />
          <form action="/operador/conciliacao" method="get" className="search-box">
            <input
              className="input"
              name="alerta"
              aria-label="Filtrar nesta lista"
              defaultValue={alertText}
              placeholder="Buscar movimentação, cliente ou valor"
            />
            <button className="btn btn-sm" type="submit">
              Buscar
            </button>
          </form>
        </AdminBar>
        {error || !result ? (
          <div className="empty">
            <h3>{summaryError ? "Conciliação indisponível" : "Nada a conferir"}</h3>
            <p>Diferenças entre o banco e o sistema aparecem aqui.</p>
          </div>
        ) : (
          <>
            <AdminTable label="Movimentações a conferir" scroll>
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Movimentação no Asaas</th>
                  <th className="r">Valor</th>
                  <th>Situação</th>
                  <th className="r">Ação</th>
                </tr>
              </thead>
              <tbody>
                {tableRows.map((row) => (
                  <tr key={keyOf(row)}>
                    <td>{row.happened_at ? formatDateTime(row.happened_at) : "Data indisponível"}</td>
                    <td>
                      <div className="cell-main">{title(row)}</div>
                      <div className="cell-sub">
                        {row.store_name ? `${row.store_name} · ` : ""}
                        {row.charge_id ?? row.ref}
                      </div>
                    </td>
                    <td className="r strong">{money(row.amount_cents)}</td>
                    <td>
                      <span className="badge b-orange">Pendente</span>
                    </td>
                    <td>
                      <div className="row-actions">
                        <Link className="btn btn-sm btn-primary" href={`/operador/conciliacao?abrir=${encodeURIComponent(keyOf(row))}`}>
                          Conciliar
                        </Link>
                        <details className="op-menu">
                          <summary className="btn btn-sm">Mais</summary>
                          <div className="menu">
                            <Link href={`/operador/auditoria?grupo=dinheiro&referencia=${encodeURIComponent(row.ref)}`}>Auditoria</Link>
                          </div>
                        </details>
                      </div>
                    </td>
                  </tr>
                ))}
                {!tableRows.length && (
                  <tr>
                    <td colSpan={5}>
                      <div className="empty">
                        <h3>Tudo conciliado</h3>
                        <p>Movimentações sem vínculo aparecerão aqui.</p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </AdminTable>
            <AdminPagination page={result.page} count={result.count} pageSize={100} href={pageHref} label="Páginas da conciliação" />
          </>
        )}
      </AdminPanel>
      {selected && (
        <>
          <Link className="overlay open" href="/operador/conciliacao" aria-label="Fechar detalhes" />
          <aside id="alerta-selecionado" className="drawer open" role="dialog" aria-modal="true">
            <div className="drawer-head">
              <div>
                <h2>{title(selected)}</h2>
                <p>{selected.happened_at ? formatDateTime(selected.happened_at) : "Data indisponível"}</p>
              </div>
              <Link href="/operador/conciliacao" aria-label="Fechar">
                ×
              </Link>
            </div>
            <div className="drawer-body">
              <div className="d-section" role="group" aria-label="Comparação entre sistema e Asaas">
                <h3>Comparação sistema × Asaas</h3>
                <dl className="kv">
                  <div>
                    <dt>Referência</dt>
                    <dd>
                      <code>{selected.ref}</code>
                    </dd>
                  </div>
                  <div>
                    <dt>Loja</dt>
                    <dd>{selected.store_name ?? "Indisponível"}</dd>
                  </div>
                  <div>
                    <dt>Valor na emissão</dt>
                    <dd>{charge?.data ? formatCents(Number(charge.data.amount_cents)) : "Emissão não localizada"}</dd>
                  </div>
                  <div>
                    <dt>Valor recebido no evento</dt>
                    <dd>{money(selected.amount_cents)}</dd>
                  </div>
                  <div>
                    <dt>Situação da comparação</dt>
                    <dd>{comparison ? comparisonLabel[comparison] : "Pendente"}</dd>
                  </div>
                  <div>
                    <dt>Retorno</dt>
                    <dd>{outcomeLabel(selected.outcome)}</dd>
                  </div>
                </dl>
                <p>Equipe indicada: Financeiro</p>
              </div>
              <div className="d-section">
                <h3>Resolver</h3>
                {canFinance &&
                  (selected.kind === "payout_stuck" ? (
                    <OperatorRecoverStuckPayout
                      payoutId={selected.ref}
                      mode="confirm_absent"
                      label="Confirmar ausência no banco"
                      warning="Confira o extrato antes de confirmar."
                      confirmLabel="Conferi o extrato."
                    />
                  ) : selected.kind === "asaas_operation_uncertain" ? (
                    <OperatorUncertainChargeActions operationId={selected.ref} />
                  ) : (
                    <OperatorReconciliationActions row={selected} />
                  ))}
              </div>
            </div>
          </aside>
        </>
      )}
    </>
  );
}
