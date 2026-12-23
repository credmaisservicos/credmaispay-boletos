import Link from "next/link";
import { answerCustomerRequest, updateCustomerRequest } from "@/app/actions/customer-requests";
import { addInternalNote } from "@/app/actions/operations";
import { manageOperatorCustomerRequest } from "@/app/actions/request-management";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { AdminQuickReplies } from "./operator-service-controls";
import { Icon } from "@/components/op/icon";
import { contactLinks, slaStatus } from "@/lib/operator/service-rules.mjs";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { formatCpf, formatDateTime, waitLabel } from "@/lib/ui/labels";
import { cpfHref } from "@/lib/security/document-ref.mjs";

export type CustomerRequestRow = {
  id: string;
  cpf: string;
  customer_name: string;
  store_id: string | null;
  sale_id: string | null;
  kind: string;
  message: string;
  status: string;
  response: string | null;
  created_at: string;
  responded_at: string | null;
};

export type CustomerRequestInbox = {
  items: CustomerRequestRow[];
  count: number;
  selected: CustomerRequestRow | null;
  contacts: { id: string; phone: string | null }[];
};

export type CustomerInboxMetrics = {
  days?: { day: string; count: number }[];
  kinds?: { kind: string; count: number }[];
  responded_count?: number;
  average_response_ms?: number | null;
  rating_count?: number;
  average_rating?: number | null;
};

export type InternalNote = { id: string; body: string; created_at: string; author_id: string };

export type TeamOperator = { user_id: string; display_name: string | null };

export const KINDS: Record<string, string> = {
  renegociacao: "Renegociação",
  segunda_via: "Segunda via",
  atualizar_dados: "Atualizar dados",
  duvida: "Dúvida",
  outro: "Outro",
  mudar_vencimento: "Mudar vencimento",
  cancelamento: "Cancelamento",
  comprovante: "Comprovante",
  golpe: "Possível golpe",
  nao_reconheco: "Não reconhece a compra",
};

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadRequestsView({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    loja?: string;
    abrir?: string;
    pedido?: string;
    eventos?: string;
    filtro?: string;
    respondido?: string;
    erro?: string;
    atualizado?: string;
    lote?: string;
    falhas?: string;
    sem_aviso?: string;
    equipe?: string;
    nota?: string;
    anexo?: string;
  }>;
}) {
  const { client, membership } = await requireOperator();
  const canSeeCpf = operatorCan(membership.operator_role, "credit");
  const params = await searchParams;
  const query = (params.q ?? "").trim().slice(0, 100);
  const storeId = UUID.test(params.loja ?? "") ? params.loja! : "";
  const requestQuery = canSeeCpf ? query : "";
  const openId = UUID.test(params.abrir ?? "") ? params.abrir! : UUID.test(params.pedido ?? "") ? params.pedido! : null;
  const filter = ["abertos", "respondidos", "encerrados", "todos", "nao-reconhece"].includes(params.filtro ?? "")
    ? params.filtro!
    : "abertos";
  const oneDayAgo = new Date();
  oneDayAgo.setTime(oneDayAgo.getTime() - 86_400_000);
  const [{ data }, { data: replies }, _storeOptionsResult, metricsResult, totalResult, waitingResult] = await Promise.all([
    client.rpc("operator_customer_request_inbox", {
      p_filter: filter,
      p_query: requestQuery,
      p_store_id: storeId || undefined,
      p_page: 1,
      p_page_size: 100,
      p_request_id: openId || undefined,
    }),
    client.from("reply_templates").select("id, title, body").order("title").limit(200),
    loadOperatorStoreOptions(client),
    openId ? Promise.resolve({ data: null, error: null }) : client.rpc("operator_customer_inbox_metrics"),
    client.from("customer_requests").select("id", { count: "exact", head: true }),
    client
      .from("customer_requests")
      .select("id", { count: "exact", head: true })
      .eq("status", "open")
      .lt("created_at", oneDayAgo.toISOString()),
  ]);
  void _storeOptionsResult;
  const metrics = metricsResult.data as CustomerInboxMetrics | null;
  const metricsValid = !metricsResult.error && Array.isArray(metrics?.days) && metrics.days.length === 14 && Array.isArray(metrics.kinds);
  const totalRequests = totalResult.count;
  const waitingRequests = waitingResult.count;
  const result = data as CustomerRequestInbox | null;
  const rows = (result?.items ?? []) as CustomerRequestRow[];
  const historyPage = Math.max(1, Number(params.eventos) || 1);
  if (openId) {
    const historyIds = [...new Set([...rows.map((row) => row.id), openId])];
    await Promise.all(
      Array.from({ length: Math.ceil(historyIds.length / 50) }, (_, index) =>
        client.rpc("customer_request_history_pages", {
          p_request_ids: historyIds.slice(index * 50, index * 50 + 50),
          p_focus: openId,
          p_page: historyPage,
        }),
      ),
    );
  }
  const active =
    (result?.selected && rows.some((row) => row.id === result.selected!.id) ? result.selected : rows.find((row) => row.id === openId)) ??
    null;
  const { data: storeRows } = await selectByIds<{ id: string; name: string }>(
    client,
    "stores",
    "id, name",
    rows.flatMap((row) => (row.store_id ? [row.store_id] : [])),
  );
  const stores = storeRows ?? [];
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const { data: salesData } = await selectByIds<{ id: string; application_id: string }>(
    client,
    "sales",
    "id, application_id",
    rows.flatMap((row) => (row.sale_id ? [row.sale_id] : [])),
  );
  const sales = salesData ?? [];
  const appOfSale = new Map(sales.map((row) => [row.id, row.application_id]));
  const [attachmentResult, teamResult, operatorResult, noteResult, renegotiationResult] = await Promise.all([
    active
      ? selectByIds<{ id: string; request_id: string; mime_type: string; created_at: string; storage_removed_at: string | null }>(
          client,
          "customer_request_attachments",
          "id, request_id, mime_type, created_at, storage_removed_at",
          [active.id],
          "request_id",
        )
      : Promise.resolve({
          data: [] as { id: string; request_id: string; mime_type: string; created_at: string; storage_removed_at: string | null }[],
          error: null,
        }),
    active
      ? client.from("customer_requests").select("id, assignee_id").eq("id", active.id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    client.from("user_memberships").select("user_id, display_name").eq("role", "operator").eq("active", true).limit(100),
    active
      ? client
          .from("operator_internal_notes")
          .select("id, body, created_at, author_id")
          .eq("entity", "customer_request")
          .eq("entity_id", active.id)
          .order("created_at")
      : Promise.resolve({ data: [] as InternalNote[], error: null }),
    active?.kind === "renegociacao"
      ? client.from("customer_renegotiation_requests").select("request_id").eq("request_id", active.id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  const attachments = attachmentResult.data ?? [];
  const operators = (operatorResult.data ?? []) as TeamOperator[];
  const assignee = teamResult.data?.assignee_id ?? "";
  const authors = new Map(operators.map((item) => [item.user_id, item.display_name || "Operador"]));
  const back = (() => {
    const search = new URLSearchParams();
    if (requestQuery) search.set("q", requestQuery);
    if (storeId) search.set("loja", storeId);
    if (filter !== "abertos") search.set("filtro", filter);
    return search.toString();
  })();
  const hrefFor = (id?: string) => `/operador/atendimentos${back ? `?${back}${id ? `&abrir=${id}` : ""}` : id ? `?abrir=${id}` : ""}`;
  const filterHref = (next: string) => {
    const search = new URLSearchParams();
    if (requestQuery) search.set("q", requestQuery);
    if (storeId) search.set("loja", storeId);
    if (next !== "abertos") search.set("filtro", next);
    return `/operador/atendimentos${search.toString() ? `?${search}` : ""}`;
  };
  const contact = active ? (result?.contacts ?? []).map((item) => contactLinks(item.phone, active.customer_name)).find(Boolean) : null;
  const contactRecord = active ? (result?.contacts ?? []).find((item) => item.phone != null) : null;
  const statusLabel = (status: string) =>
    status === "open" ? "Aguardando resposta" : status === "answered" ? "Em conversa" : status === "cancelled" ? "Cancelado" : "Encerrado";
  const statusClass = (status: string) => (status === "open" ? "b-orange" : status === "answered" ? "b-blue" : "b-neutral");
  // const detail = (row: CustomerRequestRow) => { return <AdminPanel key={row.id} />; }
  const detail =
    active &&
    (() => {
      const sla = active.status === "open" ? slaStatus(active.created_at) : null;
      const isOpen = active.status === "open" || active.status === "answered";
      return (
        <>
          <Link className="overlay open" href={hrefFor()} aria-label="Fechar atendimento" />
          <aside
            key={active.id}
            className="drawer open"
            role="dialog"
            aria-modal="true"
            aria-label={`Atendimento de ${active.customer_name}`}
          >
            <div className="drawer-head">
              <div>
                <h2>{active.customer_name}</h2>
                <p>
                  CPF{" "}
                  {canSeeCpf
                    ? formatCpf(active.cpf)
                    : active.cpf.startsWith("***")
                      ? active.cpf
                      : `***.***.***-${active.cpf.replace(/\D/g, "").slice(-2)}`}{" "}
                  · Conversa pelo app · {waitLabel(active.created_at)}
                </p>
                <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                  {sla && <span className={`sla ${sla.late ? "sla-bad" : "sla-warn"}`}>{sla.text}</span>}
                  <span className={`badge ${statusClass(active.status)}`}>{statusLabel(active.status)}</span>
                </div>
              </div>
              <Link className="btn btn-ghost" href={hrefFor()} aria-label="Fechar">
                ×
              </Link>
            </div>
            <div className="drawer-body">
              <div className="d-section">
                <h3>Conversa</h3>
                <div className="chat">
                  <div className="msg them">
                    {active.message}
                    <span className="msg-meta">
                      {active.customer_name} · {formatDateTime(active.created_at)}
                    </span>
                  </div>
                  {active.response && (
                    <div className="msg me">
                      {active.response}
                      <span className="msg-meta">CredCompras · {active.responded_at ? formatDateTime(active.responded_at) : "agora"}</span>
                    </div>
                  )}
                </div>
                {isOpen && (
                  <>
                    <div className="quick-replies">
                      <span className="small muted">Respostas prontas:</span>
                      <AdminQuickReplies
                        target={`resp-${active.id}`}
                        replies={replies ?? []}
                        vars={{ nome: active.customer_name, loja: active.store_id ? storeName.get(active.store_id) : undefined }}
                      />
                    </div>
                    <form action={answerCustomerRequest}>
                      <input type="hidden" name="id" value={active.id} />
                      <input type="hidden" name="voltar" value={back} />
                      <textarea
                        className="input"
                        id={`resp-${active.id}`}
                        name="response"
                        rows={3}
                        required
                        minLength={2}
                        maxLength={2000}
                        placeholder="Responder..."
                      />
                      <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                        <AdminSubmit className="btn btn-primary">Responder</AdminSubmit>
                        <AdminSubmit className="btn" name="close" value="1">
                          Responder e encerrar
                        </AdminSubmit>
                      </div>
                    </form>
                  </>
                )}
              </div>
              <div className="d-section">
                <h3>Links relacionados</h3>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {contactRecord &&
                    (canSeeCpf ? (
                      <Link className="btn btn-sm" href={cpfHref(active.cpf)}>
                        Ficha do cliente
                      </Link>
                    ) : (
                      <Link className="btn btn-sm" href={`/operador/cpf/r/${contactRecord.id}`}>
                        Ficha do cliente
                      </Link>
                    ))}
                  {!contactRecord && !canSeeCpf && <span className="small muted">Ficha indisponível</span>}
                  {active.sale_id && appOfSale.get(active.sale_id) && (
                    <Link className="btn btn-sm" href={`/operador/solicitacoes/${appOfSale.get(active.sale_id)}`}>
                      Abrir venda
                    </Link>
                  )}
                  {renegotiationResult.data && (
                    <Link className="btn btn-sm btn-soft-purple" href={`/operador/renegociacoes/${active.id}`}>
                      Analisar renegociação
                    </Link>
                  )}
                </div>
              </div>
              <div className="d-section">
                <h3>Responsável</h3>
                <form action={updateCustomerRequest}>
                  <input type="hidden" name="id" value={active.id} />
                  <input type="hidden" name="voltar" value={back} />
                  <label className="field">
                    <span>Responsável</span>
                    <select className="select" name="assignee" defaultValue={assignee}>
                      <option value="">Sem responsável</option>
                      {operators.map((item) => (
                        <option key={item.user_id} value={item.user_id}>
                          {item.display_name || "Operador"}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Tipo do pedido</span>
                    <select className="select" name="kind" defaultValue={active.kind}>
                      {Object.entries(KINDS).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div style={{ display: "flex", gap: 8 }}>
                    <AdminSubmit className="btn">Salvar</AdminSubmit>
                    <AdminSubmit className="btn btn-primary" name="mine" value="1">
                      Pegar para mim
                    </AdminSubmit>
                  </div>
                </form>
              </div>
              <div className="d-section">
                <h3>Anexo e nota</h3>
                {attachments.map((file) => (
                  <p className="small" key={file.id}>
                    {file.storage_removed_at ? (
                      "Arquivo removido pela política de retenção"
                    ) : (
                      <a href={`/api/operador/anexo/${file.id}`} target="_blank" rel="noreferrer">
                        Abrir {file.mime_type === "application/pdf" ? "PDF" : "arquivo"}
                      </a>
                    )}{" "}
                    · {formatDateTime(file.created_at)}
                  </p>
                ))}
                {isOpen && (
                  <form
                    action={`/api/operador/atendimentos/anexo?${back ? `${back}&` : ""}request_id=${active.id}`}
                    method="post"
                    encType="multipart/form-data"
                  >
                    <label className="field">
                      <span>Anexar arquivo à resposta</span>
                      <input name="file" type="file" required accept="application/pdf,image/png,image/jpeg" />
                    </label>
                    <AdminSubmit className="btn">Enviar arquivo</AdminSubmit>
                  </form>
                )}
                <form action={addInternalNote} style={{ marginTop: 10 }}>
                  <input type="hidden" name="entity" value="customer_request" />
                  <input type="hidden" name="entity_id" value={active.id} />
                  <input type="hidden" name="voltar" value={back} />
                  <label className="field">
                    <span>Nota interna</span>
                    <textarea className="input" name="body" rows={2} required maxLength={2000} />
                  </label>
                  <AdminSubmit className="btn">Salvar nota</AdminSubmit>
                </form>
                {(noteResult.data ?? []).map((note) => (
                  <p className="small muted" key={note.id}>
                    {authors.get(note.author_id) ?? "Equipe"} · {formatDateTime(note.created_at)} · {note.body}
                  </p>
                ))}
              </div>
              <div className="d-section">
                <h3>Situação</h3>
                <details>
                  <summary className="btn btn-sm">
                    {active.status === "closed" || active.status === "cancelled" ? "Reabrir atendimento" : "Encerrar atendimento"}
                  </summary>
                  <form action={manageOperatorCustomerRequest}>
                    <input type="hidden" name="id" value={active.id} />
                    <input
                      type="hidden"
                      name="operation"
                      value={active.status === "closed" || active.status === "cancelled" ? "reopen" : "close"}
                    />
                    <input type="hidden" name="voltar" value={back} />
                    <label className="field">
                      <span>Motivo</span>
                      <textarea className="input" name="reason" minLength={3} maxLength={300} required />
                    </label>
                    <label className="small">
                      <input type="checkbox" required /> Confirmo a alteração da situação.
                    </label>
                    <AdminSubmit className="btn">Confirmar alteração</AdminSubmit>
                  </form>
                </details>
              </div>
            </div>
            <div className="drawer-foot">
              <Link className="btn btn-primary" href={`#resp-${active.id}`}>
                Responder
              </Link>
              <details className="op-menu">
                <summary className="btn btn-sm">
                  Mais <Icon name="chevD" size={13} />
                </summary>
                <div className="menu">
                  {contact?.wa && (
                    <a href={contact.wa} target="_blank" rel="noreferrer">
                      WhatsApp
                    </a>
                  )}
                  {contact?.tel && <a href={contact.tel}>Ligar</a>}
                  <Link href={hrefFor()}>Fechar painel</Link>
                </div>
              </details>
            </div>
          </aside>
        </>
      );
    })();
  return {
    searchParams,
    client,
    membership,
    canSeeCpf,
    params,
    query,
    storeId,
    requestQuery,
    openId,
    filter,
    oneDayAgo,
    data,
    replies,
    _storeOptionsResult,
    metricsResult,
    totalResult,
    waitingResult,
    metrics,
    metricsValid,
    totalRequests,
    waitingRequests,
    result,
    rows,
    historyPage,
    active,
    storeRows,
    stores,
    storeName,
    salesData,
    sales,
    appOfSale,
    attachmentResult,
    teamResult,
    operatorResult,
    noteResult,
    renegotiationResult,
    attachments,
    operators,
    assignee,
    authors,
    back,
    hrefFor,
    filterHref,
    contact,
    contactRecord,
    statusLabel,
    statusClass,
    detail,
  };
}

export type RequestsView = Exclude<Awaited<ReturnType<typeof loadRequestsView>>, { early: unknown }>;
