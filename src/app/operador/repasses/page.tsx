import Link from "next/link";
import { approveStoreAdvance, retryStorePayout } from "@/app/actions/payments";
import { approveStoreAdvanceBatch } from "@/app/actions/advance-batch";
import { retryFailedPayouts } from "@/app/actions/improvements";
import { getBankConfig } from "@/lib/bank/asaas-api";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { operatorCan } from "@/lib/operator/permissions";
import { requireOperator } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import {
  loadAdvanceDestinations,
  loadAdvanceQueue,
  loadOperatorPayoutPage,
  OPERATOR_PAYOUT_FILTERS,
  readOperatorPayoutFilters,
  type OperatorPayoutRow,
} from "@/lib/operator/payouts";
import { PAYOUT_STATUS, formatCents, todayInBrazil } from "@/lib/ui/labels";
import { Icon } from "@/components/op/icon";
import { PendingSubmit } from "@/components/pending-submit";
import { AdminAlert, AdminBar, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminTable } from "@/components/operator/admin-ui";

type Params = {
  filtro?: string;
  q?: string;
  abrir?: string;
  aprovar?: string;
  erro?: string;
  antecipacao?: string;
  loja?: string;
  de?: string;
  ate?: string;
  pagina?: string;
  confirmar?: string;
};
type BatchReviewRow = {
  payout_id: string;
  approval_id: string;
  store_name: string;
  amount_cents: number;
  payout_method: string;
  masked_destination: string;
};
type ViewRow = OperatorPayoutRow & { status: string; customer_name?: string | null; masked_destination?: string | null };

const money = (cents: number | null | undefined) => (cents == null ? "Indisponível" : formatCents(Number(cents)));
const waitingHours = (row: { created_at?: string | null }) =>
  row.created_at ? Math.max(0, Math.floor((Date.now() - Date.parse(row.created_at)) / 3_600_000)) : null;
const waitingLabel = (row: { created_at?: string | null }) => {
  const hours = waitingHours(row);
  return hours == null ? "esperando há —" : `esperando há ${hours} h`;
};
const waitingTone = (row: { created_at?: string | null }) => {
  const hours = waitingHours(row);
  return hours == null ? "sla-ok" : hours >= 4 ? "sla-bad" : hours >= 3 ? "sla-warn" : "sla-ok";
};

function Disclosure({
  label,
  title,
  children,
  danger = false,
}: {
  label: string;
  title: string;
  children: React.ReactNode;
  danger?: boolean;
}) {
  const primary = label === "Aprovar";
  return (
    <details className="op-menu">
      <summary className={`btn btn-sm${danger ? " btn-red" : ""}${primary ? " btn-green" : ""}`}>
        {label}
        {!primary && (
          <>
            {" "}
            <Icon name="chevD" size={13} />
          </>
        )}
      </summary>
      <div className="menu" style={{ minWidth: 300, padding: 14 }}>
        <strong>{title}</strong>
        {children}
      </div>
    </details>
  );
}

function BatchAdvanceReview({ rows, page }: { rows: BatchReviewRow[]; page: number }) {
  return (
    <Disclosure label="Aprovar fila revisada" title="Conferir antecipações da fila">
      <form action={approveStoreAdvanceBatch} style={{ display: "grid", gap: 10, marginTop: 10 }}>
        <input type="hidden" name="aprovar" value={page} />
        {rows.map((row) => (
          <span key={row.approval_id} style={{ display: "block" }}>
            <b>{row.store_name}</b>
            <small style={{ display: "block" }}>
              Líquido {money(row.amount_cents)} · {row.payout_method === "pix" ? "Chave Pix" : "Conta Asaas"} {row.masked_destination}
            </small>
            <input type="hidden" name="aval" value={`${row.payout_id}:${row.approval_id}`} />
          </span>
        ))}
        <label>
          <input type="checkbox" name="conferido" value="yes" required /> Conferi os valores e destinos
        </label>
        <PendingSubmit className="btn btn-green" pendingLabel="Registrando…">
          Confirmar aprovações
        </PendingSubmit>
      </form>
    </Disclosure>
  );
}

function PayoutMenu({ payout, canFinance }: { payout: ViewRow; canFinance: boolean }) {
  return (
    <Disclosure label="Mais" title="Ações da antecipação">
      <div style={{ display: "grid", gap: 5, marginTop: 10 }}>
        <Link className="btn btn-sm" href={`/operador/repasses?abrir=${payout.id}`}>
          Ver detalhes
        </Link>
        {payout.status === "awaiting_approval" && canFinance && (
          <Link className="btn btn-sm btn-green" href={`/operador/repasses?confirmar=${payout.id}`}>
            Aprovar
          </Link>
        )}
        {payout.status === "failed" && canFinance && (
          <form action={retryStorePayout}>
            <input type="hidden" name="payout_id" value={payout.id} />
            <input type="hidden" name="return_to" value="repasses" />
            <button className="btn btn-sm" type="submit">
              Reenviar falha
            </button>
          </form>
        )}
        <div className="menu-sep" />
        <Link className="btn btn-sm" href={`/operador/auditoria?grupo=dinheiro&foco=repasses&referencia=${encodeURIComponent(payout.id)}`}>
          Ver auditoria
        </Link>
      </div>
    </Disclosure>
  );
}

function ApprovalAction({
  payout,
  canFinance,
  sandbox,
  confirming,
}: {
  payout: ViewRow;
  canFinance: boolean;
  sandbox: boolean;
  confirming: boolean;
}) {
  if (!canFinance || sandbox)
    return (
      <Link className="btn btn-sm" href={`/operador/repasses?abrir=${payout.id}`}>
        Ver
      </Link>
    );
  if (!confirming)
    return (
      <Link className="btn btn-sm btn-green" href={`/operador/repasses?confirmar=${payout.id}`}>
        Aprovar
      </Link>
    );
  return (
    <span className="inline-confirm" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span>
        Confirmar {money(Number(payout.amount_cents))} para {payout.store_name ?? "Loja"} · destino{" "}
        {payout.payout_method === "pix" ? "Pix" : "conta Asaas"} {payout.masked_destination ?? "indisponível"}?
      </span>
      <form action={approveStoreAdvance}>
        <input type="hidden" name="payout_id" value={payout.id} />
        <button className="btn btn-sm btn-green" type="submit">
          Confirmar
        </button>
      </form>
      <Link className="btn btn-sm" href="/operador/repasses">
        Cancelar
      </Link>
    </span>
  );
}

function Drawer({ payout, canFinance }: { payout: ViewRow; canFinance: boolean }) {
  const net = Number(payout.amount_cents);
  const status =
    payout.status === "completed"
      ? { label: "Confirmado", tone: PAYOUT_STATUS.completed.tone }
      : (PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "b-orange" });
  return (
    <>
      <Link className="overlay open" href="/operador/repasses" aria-label="Fechar detalhes" />
      <aside className="drawer open" role="dialog" aria-modal="true" aria-label="Detalhes da antecipação">
        <div className="drawer-head">
          <div>
            <h2>{payout.store_name ?? "Loja"}</h2>
            <p>Antecipação · {status.label}</p>
          </div>
          <Link href="/operador/repasses" aria-label="Fechar">
            ×
          </Link>
        </div>
        <div className="drawer-body">
          <div className="d-section">
            <h3>Valores</h3>
            <dl className="kv">
              <div>
                <dt>Valor bruto</dt>
                <dd>{money(Number(payout.gross_cents))}</dd>
              </div>
              <div>
                <dt>Comissão</dt>
                <dd>{money(Number(payout.commission_cents))}</dd>
              </div>
              <div>
                <dt>A loja recebe</dt>
                <dd>
                  <b>{money(net)}</b>
                </dd>
              </div>
            </dl>
          </div>
          <div className="d-section">
            <h3>Destino do Pix</h3>
            <dl className="kv">
              <div>
                <dt>Forma</dt>
                <dd>{payout.payout_method === "pix" ? "Chave Pix" : payout.payout_method === "asaas" ? "Conta Asaas" : "Indisponível"}</dd>
              </div>
              <div>
                <dt>Destino mascarado</dt>
                <dd>{payout.masked_destination ?? "Indisponível"}</dd>
              </div>
              <div>
                <dt>Referência</dt>
                <dd>
                  <code>{payout.provider_transfer_id ?? payout.id}</code>
                </dd>
              </div>
            </dl>
          </div>
          <div className="d-section">
            <h3>Situação</h3>
            <p>
              <span className={`badge ${status.tone}`}>{status.label}</span>
            </p>
          </div>
        </div>
        <div className="drawer-foot">
          {payout.status === "awaiting_approval" && canFinance ? (
            <Disclosure label={`Aprovar ${money(net)}`} title="Confirmar aprovação">
              <form action={approveStoreAdvance} style={{ display: "grid", gap: 10, marginTop: 10 }}>
                <input type="hidden" name="payout_id" value={payout.id} />
                <label>
                  <input type="checkbox" required /> Conferi a unidade, o valor líquido e o destino.
                </label>
                <button className="btn btn-green" type="submit">
                  Confirmar aprovação
                </button>
              </form>
            </Disclosure>
          ) : payout.status === "failed" && canFinance ? (
            <form action={retryStorePayout}>
              <input type="hidden" name="payout_id" value={payout.id} />
              <input type="hidden" name="return_to" value="repasses" />
              <button className="btn btn-red" type="submit">
                Reenviar {money(net)}
              </button>
            </form>
          ) : null}
        </div>
      </aside>
    </>
  );
}

export default async function OperatorPayoutsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canFinance = operatorCan(membership.operator_role, "finance");
  const sandbox = getBankConfig()?.environment === "sandbox";
  const { data: setting } = (await createSupabaseAdminClient()
    ?.from("platform_settings")
    .select("dual_approval_limit_cents")
    .eq("singleton", true)
    .maybeSingle()) ?? { data: null };
  void setting;
  const monthKey = todayInBrazil().slice(0, 7);
  const monthStart = new Date(`${monthKey}-01T00:00:00-03:00`);
  const nextMonthStart = new Date(monthStart);
  nextMonthStart.setUTCMonth(nextMonthStart.getUTCMonth() + 1);
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "America/Sao_Paulo" }).format(
    new Date(`${monthKey}-15T12:00:00-03:00`),
  );
  const [summaryResult, advanceQueue, completedMonth] = await Promise.all([
    client.rpc("payout_status_summary"),
    loadAdvanceQueue(client, Math.max(1, Number(params.aprovar) || 1)),
    client
      .from("store_payouts")
      .select("amount_cents, commission_cents")
      .eq("status", "completed")
      .gte("completed_at", monthStart.toISOString())
      .lt("completed_at", nextMonthStart.toISOString()),
  ]);
  const summary = new Map(
    ((summaryResult.error ? [] : (summaryResult.data ?? [])) as { status: string; item_count: number; amount_cents: number }[]).map(
      (row) => [row.status, { count: Number(row.item_count), amount: Number(row.amount_cents) }],
    ),
  );
  const stat = (key: string) => summary.get(key) ?? { count: 0, amount: 0 };
  const monthPaid = completedMonth.error ? null : (completedMonth.data ?? []).reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const monthCommission = completedMonth.error
    ? null
    : (completedMonth.data ?? []).reduce((sum, row) => sum + Number(row.commission_cents), 0);
  const filters = readOperatorPayoutFilters(params, OPERATOR_PAYOUT_FILTERS[0]);
  const history = await loadOperatorPayoutPage(client, filters, Math.max(1, Number(params.pagina) || 1));
  const applicationIds = advanceQueue.rows.map((row) => row.application_id).filter((id): id is string => Boolean(id));
  const { data: applications } = applicationIds.length
    ? await client.from("applications").select("id,protocol,customer_id").in("id", applicationIds)
    : { data: [] as { id: string; protocol: string | null; customer_id: string | null }[] };
  const customerIds = (applications ?? []).map((row) => row.customer_id).filter((id): id is string => Boolean(id));
  const { data: customers } = customerIds.length
    ? await client.from("customers").select("id,full_name").in("id", customerIds)
    : { data: [] as { id: string; full_name: string | null }[] };
  const applicationById = new Map((applications ?? []).map((row) => [row.id, row]));
  const customerById = new Map((customers ?? []).map((row) => [row.id, row.full_name]));
  const destinationByStore =
    typeof loadAdvanceDestinations === "function"
      ? await loadAdvanceDestinations(client, advanceQueue.rows)
      : new Map<string, string | null>();
  const rows = advanceQueue.rows.map((row) => {
    const application = row.application_id ? applicationById.get(row.application_id) : undefined;
    const customer = application?.customer_id ? customerById.get(application.customer_id) : null;
    return {
      ...row,
      status: "awaiting_approval",
      masked_destination: destinationByStore.get(row.store_id) ?? null,
      customer_name: [customer, application?.protocol].filter(Boolean).join(" · ") || "Contrato indisponível",
    };
  }) as unknown as ViewRow[];
  const approvals =
    canFinance && !sandbox && rows.length && !(await isPreviewMode())
      ? await client.rpc("review_store_advance_batch", { p_payout_ids: rows.map((row) => row.id) })
      : { data: [], error: null };
  const reviewRows = (approvals.data ?? []) as BatchReviewRow[];
  const selected = params.abrir ? [...rows, ...(history.rows as ViewRow[])].find((row) => row.id === params.abrir) : undefined;
  const tab = params.filtro ?? "pendentes";
  const tabHref = (value: string) => (value === "pendentes" ? "/operador/repasses" : `/operador/repasses?filtro=${value}`);
  const status = (row: ViewRow) =>
    row.status === "completed"
      ? { label: "Confirmado", tone: PAYOUT_STATUS.completed.tone }
      : (PAYOUT_STATUS[row.status] ?? { label: row.status, tone: "b-orange" });
  const pendingRows = filters.q
    ? rows.filter((row) => `${row.store_name ?? ""} ${row.customer_name ?? ""}`.toLocaleLowerCase().includes(filters.q.toLocaleLowerCase()))
    : rows;
  const visibleHistory = (history.rows as ViewRow[]).filter((row) =>
    tab === "aprovadas"
      ? row.status === "completed"
      : tab === "falhas"
        ? row.status === "failed"
        : tab === "processando"
          ? row.status === "processing"
          : true,
  );
  const visible = tab === "pendentes" ? pendingRows : visibleHistory;
  // Advances are created only after the customer accepts the contract: show what is coming instead of a bare empty list.
  const pendingContracts =
    tab === "pendentes" && !visible.length && !filters.q
      ? await client.from("sale_contracts").select("sale_id").eq("status", "pending").limit(500)
      : null;
  const pendingSaleIds = (pendingContracts?.data ?? []).map((row) => row.sale_id);
  const { count: upcoming } = pendingSaleIds.length
    ? await client
        .from("sales")
        .select("id", { count: "exact", head: true })
        .in("id", pendingSaleIds)
        .eq("payout_model", "advance")
        .in("status", ["active", "paid"])
    : { count: 0 };
  return (
    <>
      <span id="a-aprovar" className="screen-reader-only">
        Antecipações a aprovar
      </span>
      <span id="envio-processing" className="screen-reader-only">
        Transferências em acompanhamento
      </span>
      <span id="historico" className="screen-reader-only">
        Histórico de falhas
      </span>

      <AdminHeading
        title="Antecipações"
        description="Lojas pedindo para receber antes as parcelas dos clientes. Aprovar manda o Pix na hora, já descontada a comissão."
      />
      {sandbox && <AdminAlert tone="warning">Ambiente de teste: aprovações não movimentam dinheiro real.</AdminAlert>}
      {params.antecipacao === "aprovada" && (
        <AdminAlert tone="success">Antecipação aprovada. O Pix será enviado conforme a fila configurada.</AdminAlert>
      )}
      {params.erro && <AdminAlert tone="danger">Não foi possível concluir a ação. Atualize a fila e tente novamente.</AdminAlert>}
      <AdminMetrics>
        <AdminMetric
          label="Aguardando aprovação"
          value={advanceQueue.error ? "—" : money(advanceQueue.amount_cents)}
          hint={
            advanceQueue.error
              ? "Fila indisponível"
              : `${advanceQueue.count} ${advanceQueue.count === 1 ? "pedido" : "pedidos"} esperando você`
          }
        />
        <AdminMetric
          label="Falhas no Pix"
          value={summaryResult.error ? "—" : stat("failed").count}
          hint={summaryResult.error ? "Resumo indisponível" : "precisam de reenvio"}
        />
        <AdminMetric
          label={<>Pagas em {monthLabel}</>}
          value={monthPaid === null ? "—" : money(monthPaid)}
          hint="em antecipações concluídas no mês"
        />
        <AdminMetric
          label={<>Comissão em {monthLabel}</>}
          value={monthCommission === null ? "—" : money(monthCommission)}
          hint="receita da CredCompras no mês"
        />
      </AdminMetrics>
      <AdminPanel className="is-flush">
        <AdminBar>
          <nav className="tabs" aria-label="Situação das antecipações">
            {[
              ["pendentes", "Pendentes", advanceQueue.count],
              ["falhas", "Com falha", stat("failed").count],
              ["aprovadas", "Aprovadas", stat("completed").count],
              ["todas", "Todas", history.count],
            ].map(([key, label, total]) => (
              <Link key={String(key)} className={`tab${tab === key ? " active" : ""}`} href={tabHref(String(key))}>
                {label} <span className="t-count">{summaryResult.error && key !== "pendentes" ? "—" : total}</span>
              </Link>
            ))}
          </nav>
          <span style={{ flex: 1 }} />
          <form action="/operador/repasses" method="get" className="search-box">
            <input className="input" name="q" aria-label="Filtrar nesta lista" defaultValue={filters.q} placeholder="Loja ou contrato" />
            <input type="hidden" name="filtro" value={tab} />
            <button className="btn btn-sm" type="submit">
              Buscar
            </button>
          </form>
        </AdminBar>
        {canFinance && reviewRows.length > 0 && (
          <AdminBar>
            <BatchAdvanceReview rows={reviewRows} page={advanceQueue.page} />
            {stat("failed").count > 0 && (
              <form action={retryFailedPayouts}>
                <button className="btn btn-sm btn-red" type="submit">
                  Reenviar falhas
                </button>
              </form>
            )}
          </AdminBar>
        )}
        <>
          <AdminTable label="Repasses por loja" scroll>
            <thead>
              <tr>
                <th>Loja</th>
                <th className="r">Parcelas</th>
                <th className="r">Valor líquido</th>
                <th>Situação</th>
                <th className="r">Ação</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const st = status(row);
                const awaiting = row.status === "awaiting_approval";
                return (
                  <tr key={row.id}>
                    <td>
                      <div className="cell-main">{row.store_name ?? "Loja"}</div>
                      <div className="cell-sub">{row.customer_name ?? "Cliente"}</div>
                      {awaiting && (
                        <span className={`sla ${waitingTone(row)}`}>
                          <Icon name="clock" size={12} />
                          {waitingLabel(row)}
                        </span>
                      )}
                    </td>
                    <td className="r">—</td>
                    <td className="r strong">
                      <div>{money(Number(row.amount_cents))}</div>
                      <div className="cell-sub">
                        bruto {money(Number(row.gross_cents))} · comissão {money(Number(row.commission_cents))}
                      </div>
                    </td>
                    <td>
                      <span className={`badge ${st.tone}`}>{st.label}</span>
                    </td>
                    <td>
                      <div className="row-actions">
                        {awaiting ? (
                          <ApprovalAction payout={row} canFinance={canFinance} sandbox={sandbox} confirming={params.confirmar === row.id} />
                        ) : (
                          <Link className="btn btn-sm" href={`/operador/repasses?abrir=${row.id}`}>
                            Ver
                          </Link>
                        )}
                        <PayoutMenu payout={row} canFinance={canFinance} />
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!visible.length && (
                <tr>
                  <td colSpan={8}>
                    <div className="empty">
                      <h3>Nenhuma antecipação aqui</h3>
                      <p>
                        {tab === "pendentes" && upcoming ? (
                          <>
                            {upcoming} {upcoming === 1 ? "venda vai gerar antecipação" : "vendas vão gerar antecipação"} quando o cliente
                            aceitar o contrato. <Link href="/operador/contratos">Ver aguardando aceite</Link>
                          </>
                        ) : (
                          "A antecipação aparece aqui depois que o cliente aceita o contrato e paga a entrada, quando houver. Nada esperando nesta aba agora."
                        )}
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </AdminTable>
          <div className="table-foot">Use “Aprovar selecionadas” para revisar os valores e destinos antes do envio.</div>
        </>
      </AdminPanel>
      {selected && <Drawer payout={selected} canFinance={canFinance} />}
    </>
  );
}
