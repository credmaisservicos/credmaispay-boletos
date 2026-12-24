import Link from "next/link";
import { Icon } from "@/components/op/icon";
import { AdminAlert, AdminBar, AdminHeading, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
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
import { parseMoneyCents } from "@/lib/ui/money";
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
  ["todas", "Todas"],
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
  const params: Params = Object.fromEntries(
    Object.entries(await searchParams).filter(([, value]) => typeof value === "string"),
  );
  const canCredit = operatorCan(membership.operator_role, "credit");
  const isAdmin = operatorCan(membership.operator_role, "admin");
  const requestedFilter = params.aba === "todas" ? "todas" : params.filtro;
  const filter = ["todos", "todas", "na-loja", "aguardando", "em-analise", "informacao"].includes(requestedFilter ?? "")
    ? requestedFilter!
    : "todos";
  const rawQuery = (params.q ?? "").trim().slice(0, 100);
  const storeFilter = validUuid(params.loja) ? params.loja! : "";
  const order = params.ordem && Object.hasOwn(ORDER, params.ordem) ? params.ordem : "espera";
  const requestedPage = Number(params.pagina ?? "1");
  const minValue = parseMoneyCents(params.min ?? "");
  const maxValue = parseMoneyCents(params.max ?? "");
  const rangeInvalid = Number.isFinite(minValue) && Number.isFinite(maxValue) && minValue > maxValue;
  const loaded = await loadOperatorQueue(context, {
    requestedPage,
    filter,
    rawQuery,
    storeFilter,
    minCents: rangeInvalid ? null : Number.isFinite(minValue) ? minValue : null,
    maxCents: rangeInvalid ? null : Number.isFinite(maxValue) ? maxValue : null,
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
    viewerOf,
    singleMode,
  } = loaded;
  const currentSearch = new URLSearchParams();
  if (filter !== "todos") currentSearch.set("filtro", filter);
  if (rawQuery) currentSearch.set("q", rawQuery);
  if (storeFilter) currentSearch.set("loja", storeFilter);
  if (params.min) currentSearch.set("min", params.min);
  if (params.max) currentSearch.set("max", params.max);
  if (params.minhas === "1" && !singleMode) currentSearch.set("minhas", "1");
  if (order !== "espera") currentSearch.set("ordem", order);
  const currentQuery = normalizeQueueFilter(currentSearch.toString()) ?? "";
  const normalizeSavedQueueFilter = (raw: string) => normalizeQueueFilter(raw || currentQuery);
  // Online pre-registrations wait for the store proposal; an empty queue points to them instead of looking broken.
  const waitingForms =
    result?.count === 0 && canCredit
      ? ((await context.client.from("pre_applications").select("id", { count: "exact", head: true }).in("status", ["new", "opened"]))
          .count ?? 0)
      : 0;
  const page = result?.page ?? 1;
  const pages = result?.page_count ?? 1;
  const hrefFor = (nextFilter: string, nextPage = 1, nextOrder = order, mine = params.minhas === "1") => {
    const search = new URLSearchParams(currentSearch);
    search.delete("filtro");
    search.delete("ordem");
    search.delete("minhas");
    if (nextFilter !== "todos") search.set("filtro", nextFilter);
    if (nextOrder !== "espera") search.set("ordem", nextOrder);
    if (mine && !singleMode) search.set("minhas", "1");
    if (nextPage > 1) search.set("pagina", String(nextPage));
    const query = search.toString();
    return "/operador/fila" + (query ? "?" + query : "");
  };
  const returnTo = hrefFor(filter, page);
  const drawerHref = (id: string) => returnTo + (returnTo.includes("?") ? "&" : "?") + "abrir=" + id;
  type QueueRow = (typeof pageRows)[number];
  const mayAnalyze = (row: QueueRow) => row.item_type === "application" && canCredit && ["submitted", "in_review"].includes(row.status) &&
    (!row.assigned_to || row.assigned_to === user.id || isAdmin);
  const nextStep = (row: QueueRow) => {
    if (row.item_type === "contract") return row.contract_stage === "identidade" ? "Conferência de identidade" : row.contract_stage === "envio" ? "Acompanhar envio" : "Aguardando aceite do cliente";
    if (row.status === "needs_information") return "Loja precisa responder à pendência";
    if (!row.assigned_to) return singleMode ? "Pronta para análise" : "Aguardando atribuição";
    if (row.assigned_to === user.id) return "Sua análise";
    return "Responsável pela análise — " + (operatorName.get(row.assigned_to) ?? "outro operador");
  };
  const selected = params.abrir && validUuid(params.abrir) ? pageRows.find((row) => row.id === params.abrir) : undefined;
  const selectedDetailHref = selected?.item_type === "contract" ? `/operador/solicitacoes/${selected.application_id}` : selected ? `/operador/solicitacoes/${selected.id}` : "/operador/solicitacoes";
  const selectedCustomer = selected ? customerOf.get(selected.customer_id) : undefined;
  const selectedCpf = selectedCustomer?.cpf ? (canCredit ? selectedCustomer.cpf : hideCpf(selectedCustomer.cpf)) : "CPF indisponível";
  const target = settings?.response_target_minutes ?? 30;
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
        <AdminHeading
          title="Fila de análise"
          description='Solicitações de crédito esperando decisão. "Analisar" abre o modo sequência; clicar na linha mostra a ficha completa sem sair da fila.'
          actions={
            <>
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
                  {canCredit && <Link href={hrefFor(filter, 1, "maior")}>Ordenar por maior valor</Link>}
                  {isAdmin && <Link href={`${hrefFor(filter)}#controles`}>Controles da fila</Link>}
                </div>
              </details>
            </>
          }
        />
        {params.erro && <AdminAlert tone="danger">Não foi possível concluir a ação. Atualize a fila e tente novamente.</AdminAlert>}
        {rangeInvalid && <AdminAlert tone="danger">O valor mínimo não pode ser maior que o valor máximo.</AdminAlert>}
        {params.meta && <AdminAlert tone="success">Meta de resposta salva.</AdminAlert>}
        {params.salvo && <AdminAlert tone="success">Filtro salvo.</AdminAlert>}
        {params.removido && <AdminAlert tone="success">Filtro removido.</AdminAlert>}
        {params.atribuida && <AdminAlert tone="success">Atribuição registrada.</AdminAlert>}
        {params.vazia && <AdminAlert tone="info">Nenhuma ficha livre para pegar agora.</AdminAlert>}
          <div className="a2-panel is-flush a2-queue-results">
            <AdminBar>
              <nav className="tabs" aria-label="Etapa da fila">
                {FILTERS.map(([key, label]) => (
                  <Link
                    key={key}
                    aria-current={key === filter ? "page" : undefined}
                    className={`tab${filter === key ? " active" : ""}`}
                    href={hrefFor(key)}
                  >
                    {label}
                    {result && <span className="t-count">{counts[key] ?? 0}</span>}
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
              {canCredit && !singleMode && <Link className="btn btn-sm" href={hrefFor(filter, 1, order, params.minhas !== "1")}>
                {params.minhas === "1" ? "Todas as atribuições" : "Só as minhas"}
              </Link>}
              {currentSearch.size > 0 && <Link className="btn btn-sm" href="/operador/fila">Limpar filtros</Link>}
              <form className="search-box" method="get">
                {Array.from(currentSearch.entries()).map(([name, value]) =>
                  name === "q" ? null : <input key={name} type="hidden" name={name} value={value} />
                )}
                <Icon name="search" size={15} />
                <input className="input" name="q" aria-label="Filtrar nesta fila" defaultValue={rawQuery} placeholder="Cliente, CPF, loja ou protocolo" />
              </form>
            </AdminBar>
            {!result ? (
              <AdminAlert tone="danger">Não foi possível carregar a fila. <Link href={returnTo}>Tentar novamente</Link></AdminAlert>
            ) : result.count === 0 ? (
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
            ) : (
              <>
            {!singleMode && <form id="queue-bulk" action={assignFromQueue} hidden>{queueForm}</form>}
            <AdminTable label="Fichas na fila" scroll>
                <thead>
                  <tr>
                    {!singleMode && <th className="check-cell">
                      <span className="screen-reader-only">Selecionar</span>
                    </th>}
                    <th>Cliente</th>
                    <th>Compra</th>
                    <th className="r">Valor</th>
                    <th>Situação</th>
                    <th>Espera</th>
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
                    const canDecide = mayAnalyze(row);
                    const contractHref = row.application_id ? `/operador/solicitacoes/${row.application_id}` : "/operador/contratos";
                    const contractAction = row.contract_stage === "identidade"
                      ? <Link className="btn btn-sm btn-primary" href="/operador/identidade">Ver identidade</Link>
                      : row.contract_stage === "envio"
                        ? <Link className="btn btn-sm btn-primary" href="/operador/contratos">Ver envio</Link>
                        : <Link className="btn btn-sm btn-primary" href={contractHref}>Continuar contrato</Link>;
                    return (
                      <tr key={`${row.item_type}-${row.id}`} data-open="ficha">
                        {!singleMode && <td className="check-cell">
                          {row.item_type === "application" && <input
                              disabled={!canCredit}
                              className="row-check"
                              type="checkbox"
                              form="queue-bulk"
                              name="application_id"
                              value={row.id}
                              aria-label={`Selecionar ${title}`}
                            />}
                        </td>}
                        <td>
                          <Link href={drawerHref(row.id)}>
                            <div className="cell-main">{title}</div>
                          </Link>
                          <div className="cell-sub">
                            {row.protocol} {"\u00b7"} CPF {customer?.cpf ? hideCpf(customer.cpf) : "\u2014"}
                          </div>
                        </td>
                        <td>
                          <div>{row.sale_description ?? "Compra de crédito"}</div>
                          {canCredit && app?.buyer_company?.legal_name && <div className="cell-sub">{app.buyer_company.legal_name}</div>}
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
                            {row.customer_waiting && <span className="badge b-blue">Cliente na loja</span>}
                            {row.origin === "online_form" && <span className="badge b-orange">Ficha online · termos estimados</span>}
                            {row.item_type === "contract" && <span className="badge b-orange">Contrato · {row.contract_stage === "identidade" ? "identidade" : row.contract_stage === "envio" ? "envio" : "aceite"}</span>}
                            {row.late && row.status !== "needs_information" && <span className="badge b-red">Fora da meta</span>}
                            {priority && <span className="badge b-orange">Prioridade de hoje</span>}
                          </div>
                          <div className="cell-sub">{nextStep(row)}</div>
                          {canCredit && viewerOf.has(row.id) && <div className="cell-sub">{viewerOf.get(row.id)} também abriu a ficha</div>}
                        </td>
                        <td>
                          <span className="badge"><span className="screen-reader-only">Tempo de espera:</span>{waitLabel(sentAt)}</span>
                          {row.item_type === "contract" && row.delivery_status && <div className="cell-sub">Envio: {row.delivery_status}</div>}
                        </td>
                        <td>
                          <div className="row-actions">
                            {row.item_type === "contract" ? contractAction : canDecide ? (
                              <Link
                                className="btn btn-sm btn-primary"
                                href={`/operador/analise?id=${row.id}&queue_return=${encodeURIComponent(returnTo)}`}
                              >
                                Analisar
                              </Link>
                            ) : (
                              <Link className="btn btn-sm" href={drawerHref(row.id)}>
                                Ver ficha
                              </Link>
                            )}
                            {canCredit && row.item_type === "application" && (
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
                                {canCredit && row.item_type === "application" && !singleMode && (
                                  <form action={assignFromQueue}>
                                    {queueForm}
                                    <input type="hidden" name="application_id" value={row.id} />
                                    <input type="hidden" name="assignment_action" value="me" />
                                    <button type="submit">Atribuir a mim</button>
                                  </form>
                                )}
                                <Link href={`${contractHref}?queue_return=${encodeURIComponent(returnTo)}`}>{row.item_type === "contract" ? "Abrir venda e contrato" : "Abrir ficha completa"}</Link>
                                {canCredit && row.item_type === "application" && <Link href={`/operador/solicitacoes/${row.id}?queue_return=${encodeURIComponent(returnTo)}#conversa`}>Pedir documentos</Link>}
                                {store?.phone && <a href={`tel:${store.phone}`}>Ligar para a loja</a>}
                              </div>
                            </details>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
            </AdminTable>
            {pages > 1 && (
              <nav className="toolbar" aria-label="Páginas da fila">
                {page > 1 && <Link className="btn btn-sm" href={hrefFor(filter, page - 1)}>Anterior</Link>}
                <span aria-current="page">Página {page} de {pages}</span>
                {page < pages && <Link className="btn btn-sm" href={hrefFor(filter, page + 1)}>Próxima</Link>}
              </nav>
            )}
            <div className="table-foot">
              <span>
                {result?.count ?? pageRows.length} fichas {"\u00b7"} use <span className="kbd">Alt+Shift+J</span>/<span className="kbd">Alt+Shift+K</span> para
                navegar e <span className="kbd">Enter</span> para abrir
              </span>
              <span style={{ flex: 1 }} />
              {canCredit && !singleMode && (
                <>
                  <select form="queue-bulk" name="user_id" defaultValue="" aria-label="Responsável">
                    {assignOptions}
                    <option value="">Selecione um operador</option>
                  </select>
                  <button className="btn btn-sm btn-primary" type="submit" name="assignment_action" value="other" form="queue-bulk">
                    Atribuir selecionadas
                  </button>
                  <button className="btn btn-sm" type="submit" name="assignment_action" value="me" form="queue-bulk">Atribuir a mim</button>
                  <button className="btn btn-sm" type="submit" name="assignment_action" value="remove" form="queue-bulk">Remover atribuição</button>
                </>
              )}
            </div>
              </>
            )}
          </div>
        {selected && (
          <>
            <Link className="overlay open" href={returnTo} aria-label="Fechar ficha" />
            <aside className="drawer open" role="dialog" aria-modal="true" aria-label="Detalhes da ficha">
              <div className="drawer-head">
                <div>
                  <h2>{customerOf.get(selected.customer_id)?.full_name ?? selected.customer_name ?? "Cliente"}</h2>
                  <div className="small muted">
                    {selected.protocol} {"\u00b7"} {selectedCpf}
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
                        {selected.proposed_sale_amount_cents == null ? "A definir com a loja"
                          : `${selected.proposed_installment_count}x de ${money(selected.proposed_installment_cents)}`}
                      </b>
                    </div>
                  </div>
                </div>
                <div className="d-section">
                  <h3>Situação</h3>
                  <p>{nextStep(selected)}</p>
                  <p className="muted">
                    {STATUS_TEXT[selected.status] ?? selected.status} {"\u00b7"} {waitLabel(selected.submitted_at ?? selected.created_at)}
                  </p>
                </div>
              </div>
              <div className="drawer-foot">
                {mayAnalyze(selected) && <Link className="btn btn-primary" href={`/operador/analise?id=${selected.id}&queue_return=${encodeURIComponent(returnTo)}`}>
                  Analisar esta ficha
                </Link>}
                <Link className="btn" href={`${selectedDetailHref}?queue_return=${encodeURIComponent(returnTo)}`}>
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
            {isAdmin && !settings && <AdminAlert tone="warning">Configurações da fila indisponíveis.</AdminAlert>}
            {isAdmin && settings && (
              <form action={saveResponseTarget}>
                <input type="hidden" name="return_to" value={returnTo} />
                <label>
                  Meta (minutos) <input className="input" name="minutes" type="number" min={5} max={1440} defaultValue={target} />
                </label>
                <AdminSubmit className="btn btn-sm">Salvar meta</AdminSubmit>
              </form>
            )}
            {isAdmin && settings && (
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
                  <Link href={saved.query ? `/operador/fila?${saved.query}` : "/operador/fila"}>{saved.name}</Link>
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
      </div>
    </AdminScreen>
  );
}
