import Link from "next/link";
import { Icon } from "@/components/op/icon";
import { AdminAlert, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { saveResponseTarget } from "@/app/actions/operator-tools";
import { deleteQueueFilter, saveQueueFilter } from "@/app/actions/operator-saved-filters";
import { assignFromQueue, claimNextApplication, setApplicationPriority, setAutoAssign } from "@/app/actions/credit-queue";
import { setQueuePause } from "@/app/actions/wave2";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { loadOperatorQueue } from "@/lib/operator/load-queue";
import { operatorCan } from "@/lib/operator/permissions";
import { APPLICATION_STATUS_LABELS, formatCents, waitLabel } from "@/lib/ui/labels";
import { normalizeSavedQueueFilter as normalizeQueueFilter } from "@/lib/operator/saved-queue-filter";
import { hideCpf } from "@/lib/ui/masks";
import "./operator-queue.css";
import { QueueKeyboardControls } from "./queue-keyboard-controls";

const ORDER: Record<string, string> = {
  espera: "Maior espera primeiro",
  maior: "Maior valor",
  menor: "Menor valor",
  recentes: "Mais recentes",
};
const FILTERS = [
  ["todos", "Todas abertas"],
  ["na-loja", "Cliente na loja"],
  ["aguardando", "Aguardando análise"],
  ["em-analise", "Em análise"],
  ["informacao", "Aguardando loja"],
  ["todas", "Todas as solicitações"],
] as const;
const STATUS_CLASS: Record<string, string> = {
  submitted: "b-blue",
  in_review: "b-purple",
  needs_information: "b-blue",
  approved: "b-green",
  rejected: "b-red",
};
const STATUS_TEXT: Record<string, string> = { ...APPLICATION_STATUS_LABELS, needs_information: "Aguardando loja" };
const money = (cents: number | null | undefined) => (cents == null ? "-" : formatCents(cents));
const validUuid = (value: string | undefined) => Boolean(value && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value));
type Params = {
  filtro?: string;
  aba?: string;
  q?: string;
  loja?: string;
  min?: string;
  max?: string;
  minhas?: string;
  ordem?: string;
  pagina?: string;
  abrir?: string;
  erro?: string;
  meta?: string;
  salvo?: string;
  removido?: string;
  atribuida?: string;
  vazia?: string;
};

export default async function OperatorQueuePage({ searchParams }: { searchParams: Promise<Params> }) {
  const context = await requireOperator();
  const { user, membership } = context;
  const params = await searchParams;
  const canCredit = operatorCan(membership.operator_role, "credit");
  const isAdmin = operatorCan(membership.operator_role, "admin");
  const requestedFilter = params.aba === "todas" ? "todos" : params.filtro;
  const filter = ["todos", "na-loja", "aguardando", "em-analise", "informacao"].includes(requestedFilter ?? "")
    ? requestedFilter!
    : "todos";
  const rawQuery = (params.q ?? "").trim().slice(0, 100);
  const storeFilter = validUuid(params.loja) ? params.loja! : "";
  const order = params.ordem && Object.hasOwn(ORDER, params.ordem) ? params.ordem : "espera";
  const requestedPage = Number(params.pagina ?? "1");
  const parsedMoney = (value: string | undefined) =>
    value
      ? Number(
          value
            .replace(/[^0-9,.-]/g, "")
            .replace(".", "")
            .replace(",", "."),
        ) * 100
      : Number.NaN;
  const minValue = parsedMoney(params.min),
    maxValue = parsedMoney(params.max);
  const loaded = await loadOperatorQueue(context, {
    requestedPage,
    filter,
    rawQuery,
    storeFilter,
    minCents: Number.isFinite(minValue) ? minValue : null,
    maxCents: Number.isFinite(maxValue) ? maxValue : null,
    mine: params.minhas === "1",
    order,
  });
  const {
    result,
    pageRows,
    counts,
    storeById,
    customerOf,
    contextOf,
    operatorName,
    creditTeam,
    autoAssign,
    settings,
    savedFilters,
    savedFiltersError,
    decisionsError,
  } = loaded;
  const currentSearch = new URLSearchParams();
  if (filter !== "todos") currentSearch.set("filtro", filter);
  if (rawQuery) currentSearch.set("q", rawQuery);
  if (storeFilter) currentSearch.set("loja", storeFilter);
  if (params.min) currentSearch.set("min", params.min);
  if (params.max) currentSearch.set("max", params.max);
  if (params.minhas === "1") currentSearch.set("minhas", "1");
  if (order !== "espera") currentSearch.set("ordem", order);
  const currentQuery = normalizeQueueFilter(currentSearch.toString()) ?? "";
  const normalizeSavedQueueFilter = (raw: string) => normalizeQueueFilter(raw || currentQuery);
  // Online pre-registrations wait for the store proposal; an empty queue points to them instead of looking broken.
  const waitingForms =
    result?.count === 0 && canCredit
      ? ((await context.client.from("pre_applications").select("id", { count: "exact", head: true }).in("status", ["new", "opened"]))
          .count ?? 0)
      : 0;
  const returnTo = "/operador/fila";
  const hrefFor = (nextFilter: string, nextPage = 1, nextOrder = order) => {
    const search = new URLSearchParams();
    if (nextFilter !== "todos") search.set("filtro", nextFilter);
    if (rawQuery) search.set("q", rawQuery);
    if (storeFilter) search.set("loja", storeFilter);
    if (params.min) search.set("min", params.min);
    if (params.max) search.set("max", params.max);
    if (params.minhas === "1") search.set("minhas", "1");
    if (nextOrder !== "espera") search.set("ordem", nextOrder);
    if (nextPage > 1) search.set("pagina", String(nextPage));
    const query = search.toString();
    return `/operador/fila${query ? `?${query}` : ""}`;
  };
  const selected = params.abrir && validUuid(params.abrir) ? pageRows.find((row) => row.id === params.abrir) : undefined;
  const selectedCustomer = selected ? customerOf.get(selected.customer_id) : undefined;
  const selectedCpf = selectedCustomer?.cpf ? (canCredit ? selectedCustomer.cpf : hideCpf(selectedCustomer.cpf)) : "CPF indisponível";
  if (selectedCustomer?.cpf) selectedCustomer.cpf = selectedCpf;
  const target = Number(settings?.response_target_minutes ?? 30);
  const queueForm = <input type="hidden" name="return_to" value={returnTo} />;
  const assignOptions = creditTeam
    .filter((member) => member.user_id !== user.id)
    .map((member) => (
      <option key={member.user_id} value={member.user_id}>
        {operatorName.get(member.user_id) ?? "Operador"}
      </option>
    ));

  return (
    <AdminScreen>
      <QueueKeyboardControls />
      <div className="op-proto-credit">
        <div className="screen-head">
          <div className="titles">
            <h1>Fila de análise</h1>
            <div className="lede">
              Solicitações de crédito esperando decisão. &quot;Analisar&quot; abre o modo sequência; clicar na linha mostra a ficha completa
              sem sair da fila.
            </div>
          </div>
          <div className="head-actions">
            {canCredit && (
              <form action={claimNextApplication}>
                {queueForm}
                <button className="btn btn-primary" type="submit">
                  <Icon name="layers" size={15} />
                  Analisar em sequência
                </button>
              </form>
            )}
            <details className="op-menu">
              <summary className="btn">
                Mais <Icon name="chevD" size={13} />
              </summary>
              <div className="menu">
                <Link href="/operador/solicitacoes">Todas as solicitações</Link>
                <div className="menu-sep" />
                {canCredit && <Link href="/operador/fila?ordem=maior">Ordenar por maior valor</Link>}
                {isAdmin && <Link href={`${hrefFor(filter)}#controles`}>Controles da fila</Link>}
              </div>
            </details>
          </div>
        </div>
        {params.erro && <AdminAlert tone="danger">Não foi possível concluir a ação. Atualize a fila e tente novamente.</AdminAlert>}
        {params.meta && <AdminAlert tone="success">Meta de resposta salva.</AdminAlert>}
        {params.salvo && <AdminAlert tone="success">Filtro salvo.</AdminAlert>}
        {params.removido && <AdminAlert tone="success">Filtro removido.</AdminAlert>}
        {params.atribuida && <AdminAlert tone="success">Atribuição registrada.</AdminAlert>}
        {params.vazia && <AdminAlert tone="info">Nenhuma ficha livre para pegar agora.</AdminAlert>}
        {result?.count === 0 ? (
          <div className="card a2-queue-results">
            <div className="empty">
              <div className="e-icon">
                <Icon name="checkCircle" size={26} />
              </div>
              <h3>Nenhuma ficha para analisar</h3>
              <p>Uma ficha entra nesta fila quando a loja envia a proposta completa. Ajuste a busca ou troque de aba para ver as demais.</p>
              {waitingForms > 0 && (
                <p style={{ marginTop: 10 }}>
                  <Link href="/operador/fichas">
                    {waitingForms} {waitingForms === 1 ? "ficha online aguarda" : "fichas online aguardam"} a loja enviar a proposta
                  </Link>
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="card a2-queue-results">
            <div className="toolbar">
              <nav className="tabs" aria-label="Etapa da fila">
                {FILTERS.map(([key, label]) => (
                  <Link
                    key={key}
                    className={`tab${(key === "todas" ? params.aba === "todas" : filter === key && params.aba !== "todas") ? " active" : ""}`}
                    href={key === "todas" ? "/operador/solicitacoes?aba=todas" : hrefFor(key)}
                  >
                    {label}
                    <span className="t-count">{counts[key === "todas" ? "todos" : key] ?? 0}</span>
                  </Link>
                ))}
              </nav>
              <span style={{ flex: 1 }} />
              <details className="op-menu">
                <summary className="btn btn-sm">
                  <Icon name="clock" size={13} />
                  {ORDER[order]}
                </summary>
                <div className="menu">
                  {Object.entries(ORDER).map(([key, label]) => (
                    <Link key={key} href={hrefFor(filter, 1, key)} aria-current={order === key ? "page" : undefined}>
                      {label}
                    </Link>
                  ))}
                </div>
              </details>
              <form className="search-box" method="get">
                <Icon name="search" size={15} />
                <input className="input" name="q" defaultValue={rawQuery} placeholder="Cliente, CPF, loja ou protocolo" />
              </form>
            </div>
            <form id="queue-bulk" action={assignFromQueue} hidden>
              {queueForm}
            </form>
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th className="check-cell">
                      <span className="screen-reader-only">Selecionar</span>
                    </th>
                    <th>Cliente</th>
                    <th>Compra</th>
                    <th className="r">Valor</th>
                    <th>Situação</th>
                    <th className="r">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((row) => {
                    const customer = customerOf.get(row.customer_id);
                    const store = storeById.get(row.store_id);
                    const app = contextOf.get(row.id);
                    const sentAt = row.submitted_at ?? row.created_at;
                    const status = STATUS_TEXT[row.status] ?? row.status;
                    const title = customer?.full_name ?? row.customer_name ?? "Cliente";
                    const priority = Boolean(app?.operator_priority);
                    const canDecide =
                      canCredit &&
                      ["submitted", "in_review"].includes(row.status) &&
                      (!row.assigned_to || row.assigned_to === user.id || isAdmin);
                    return (
                      <tr key={row.id} data-open="ficha">
                        <td className="check-cell">
                          <input
                            className="row-check"
                            type="checkbox"
                            form="queue-bulk"
                            name="application_id"
                            value={row.id}
                            aria-label={`Selecionar ${title}`}
                          />
                        </td>
                        <td>
                          <Link href={`${returnTo}?abrir=${row.id}`}>
                            <div className="cell-main">{title}</div>
                          </Link>
                          <div className="cell-sub">
                            {row.protocol} {"\u00b7"} CPF {customer?.cpf ? hideCpf(customer.cpf) : "\u2014"}
                          </div>
                        </td>
                        <td>
                          <div>{row.sale_description ?? "Compra de crédito"}</div>
                          <div className="cell-sub">{store?.name ?? row.store_name ?? "Loja"}</div>
                        </td>
                        <td className="r">
                          <div className="strong">
                            <span className="screen-reader-only">Valor da venda:</span>
                            {money(row.proposed_sale_amount_cents)}
                          </div>
                          <div className="cell-sub">
                            {row.proposed_sale_amount_cents == null
                              ? "valor a definir com a loja"
                              : `${row.proposed_installment_count}x de ${money(row.proposed_installment_cents)} · ${frequencyLabel(row.proposed_payment_frequency)}`}
                          </div>
                        </td>
                        <td>
                          <span className={`badge ${STATUS_CLASS[row.status] ?? ""}`}>
                            <span className="screen-reader-only">Etapa:</span>
                            {status}
                          </span>
                          <div style={{ marginTop: 4, display: "flex", gap: 5, flexWrap: "wrap" }}>
                            <span className="badge">
                              <span className="screen-reader-only">Tempo de espera:</span>esperando {waitLabel(sentAt)}
                            </span>
                            {row.origin === "online_form" && <span className="badge b-orange">Ficha online · termos estimados</span>}
                            {priority && <span className="badge b-orange">Prioridade de hoje</span>}
                          </div>
                        </td>
                        <td>
                          <div className="row-actions">
                            {canDecide ? (
                              <Link
                                className="btn btn-sm btn-primary"
                                href={`/operador/analise?id=${row.id}&queue_return=${encodeURIComponent(returnTo)}`}
                              >
                                Analisar
                              </Link>
                            ) : (
                              <Link className="btn btn-sm" href={`${returnTo}?abrir=${row.id}`}>
                                Ver ficha
                              </Link>
                            )}
                            {canCredit && (
                              <form action={setApplicationPriority}>
                                <input type="hidden" name="return_to" value={returnTo} />
                                <input type="hidden" name="application_id" value={row.id} />
                                <button
                                  className={`btn btn-sm${priority ? " btn-soft-orange" : ""}`}
                                  type="submit"
                                  name="priority"
                                  value={priority ? "0" : "1"}
                                >
                                  <Icon name="star" size={13} />
                                  {priority ? "Priorizada" : "Priorizar"}
                                </button>
                              </form>
                            )}
                            <details className="op-menu">
                              <summary className="btn btn-sm">
                                Mais <Icon name="chevD" size={13} />
                              </summary>
                              <div className="menu">
                                {canCredit && (
                                  <form action={assignFromQueue}>
                                    {queueForm}
                                    <input type="hidden" name="application_id" value={row.id} />
                                    <button type="submit">Atribuir a mim</button>
                                  </form>
                                )}
                                <Link href={`/operador/solicitacoes/${row.id}`}>Abrir ficha completa</Link>
                                <Link href={`/operador/solicitacoes/${row.id}#conversa`}>Pedir documentos</Link>
                                {store?.phone && <a href={`tel:${store.phone}`}>Ligar para a loja</a>}
                              </div>
                            </details>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="table-foot">
              <span>
                {result?.count ?? pageRows.length} fichas {"\u00b7"} use <span className="kbd">J</span>/<span className="kbd">K</span> para
                navegar e <span className="kbd">Enter</span> para abrir
              </span>
              <span style={{ flex: 1 }} />
              {canCredit && (
                <>
                  <select form="queue-bulk" name="user_id" defaultValue="me" aria-label="Responsável">
                    <option value="me">A mim</option>
                    {assignOptions}
                    <option value="">Remover atribuição</option>
                  </select>
                  <button className="btn btn-sm btn-primary" type="submit" form="queue-bulk">
                    Atribuir selecionadas
                  </button>
                </>
              )}
            </div>
          </div>
        )}
        {selected && (
          <>
            <Link className="overlay open" href={returnTo} aria-label="Fechar ficha" />
            <aside className="drawer open" role="dialog" aria-modal="true">
              <div className="drawer-head">
                <div>
                  <h2>{customerOf.get(selected.customer_id)?.full_name ?? selected.customer_name ?? "Cliente"}</h2>
                  <div className="small muted">
                    {selected.protocol} {"\u00b7"} {customerOf.get(selected.customer_id)?.cpf ?? "CPF indisponível"}
                  </div>
                </div>
                <Link className="icon-btn" href={returnTo} aria-label="Fechar">
                  <Icon name="x" size={16} />
                </Link>
              </div>
              <div className="drawer-body">
                <div className="d-section">
                  <h3>Compra pedida</h3>
                  <div className="kv">
                    <div>
                      <span>Produto</span>
                      <b>{selected.sale_description ?? "Compra de crédito"}</b>
                    </div>
                    <div>
                      <span>Loja</span>
                      <b>{storeById.get(selected.store_id)?.name ?? selected.store_name ?? "Loja"}</b>
                    </div>
                    <div>
                      <span>Valor</span>
                      <b>{money(selected.proposed_sale_amount_cents)}</b>
                    </div>
                    <div>
                      <span>Parcelas</span>
                      <b>
                        {selected.proposed_installment_count}x de {money(selected.proposed_installment_cents)}
                      </b>
                    </div>
                  </div>
                </div>
                <div className="d-section">
                  <h3>Situação</h3>
                  <p className="muted">
                    {STATUS_TEXT[selected.status] ?? selected.status} {"\u00b7"} {waitLabel(selected.submitted_at ?? selected.created_at)}
                  </p>
                </div>
              </div>
              <div className="drawer-foot">
                <Link className="btn btn-primary" href={`/operador/analise?id=${selected.id}&queue_return=${encodeURIComponent(returnTo)}`}>
                  Analisar esta ficha
                </Link>
                <Link className="btn" href={`/operador/solicitacoes/${selected.id}`}>
                  Abrir ficha completa
                </Link>
              </div>
            </aside>
          </>
        )}
        <details id="controles" className="card card-pad" style={{ marginTop: 14 }}>
          <summary className="section-title">Controles da fila</summary>
          <div className="toolbar">
            <form action={setQueuePause}>
              {queueForm}
              <label>
                Período{" "}
                <select name="minutes" defaultValue="0">
                  <option value="0">Sem pausa</option>
                  <option value="15">15 min</option>
                  <option value="30">30 min</option>
                  <option value="60">1 hora</option>
                </select>
              </label>
              <label>
                Motivo <input className="input" name="message" maxLength={200} />
              </label>
              <AdminSubmit className="btn btn-sm">Aplicar</AdminSubmit>
            </form>
            {isAdmin && (
              <form action={saveResponseTarget}>
                <input type="hidden" name="return_to" value={returnTo} />
                <label>
                  Meta (minutos) <input className="input" name="minutes" type="number" min={5} max={1440} defaultValue={target} />
                </label>
                <AdminSubmit className="btn btn-sm">Salvar meta</AdminSubmit>
              </form>
            )}
            {isAdmin && (
              <form action={setAutoAssign}>
                {queueForm}
                <input type="hidden" name="enabled" value={autoAssign ? "0" : "1"} />
                <button className="btn btn-sm" type="submit">
                  Distribuição automática: {autoAssign ? "ativa" : "desativada"}
                </button>
              </form>
            )}
          </div>
        </details>
        <details className="card card-pad" style={{ marginTop: 14 }}>
          <summary className="section-title">
            Filtros salvos {"\u00b7"} {savedFilters?.length ?? 0}/10
          </summary>
          {savedFiltersError ? (
            <AdminAlert tone="warning">Não foi possível carregar os filtros.</AdminAlert>
          ) : (
            <>
              {savedFilters?.map((saved) => (
                <div key={saved.id} className="toolbar">
                  <Link href={saved.query ? `/operador/fila?${saved.query}` : returnTo}>{saved.name}</Link>
                  <form action={deleteQueueFilter}>
                    <input type="hidden" name="id" value={saved.id} />
                    <input type="hidden" name="query" value="" />
                    <button className="btn btn-sm" type="submit">
                      Remover
                    </button>
                  </form>
                </div>
              ))}
              <form action={saveQueueFilter} className="toolbar">
                <input className="input" name="name" required maxLength={40} placeholder="Nome do filtro" />
                <input type="hidden" name="query" value={normalizeSavedQueueFilter("") ?? ""} />
                <AdminSubmit className="btn btn-sm">Salvar filtro atual</AdminSubmit>
              </form>
            </>
          )}
        </details>
        {decisionsError && <p className="small muted">Produção do operador indisponível.</p>}
      </div>
    </AdminScreen>
  );
}
