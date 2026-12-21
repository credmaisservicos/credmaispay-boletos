import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowUpRight } from "lucide-react";
import { SupportTicketForm } from "@/components/support-forms";
import { AdminAlert, AdminBadge, AdminEmpty, AdminPagination, AdminPanel, AdminTable } from "@/components/operator/admin-ui";
import { deadlineStatus } from "@/lib/operator/service-rules.mjs";
import { storeListPage } from "@/lib/store/list-filters";
import { formatDateTime, waitLabel } from "@/lib/ui/labels";
import { SUPPORT_CATEGORIES, SUPPORT_PRIORITIES, supportId, supportListQuery, supportPriority, supportProtocol } from "@/lib/support-form-state";

type TicketRow = {
  id: string; subject: string; status: string; category: keyof typeof SUPPORT_CATEGORIES;
  store_name: string | null; parent_name: string | null; store_city: string | null;
  protocol: string | null; last_message_at: string; requested_reply_at: string | null;
  assignee_id: string | null; priority: string; unread: boolean; paused: boolean; paused_until: string | null;
  response_due_at?: string | null;
};
type PageData = { items: TicketRow[]; count: number; counts: Record<string, number> };
type StoreOption = { id: string; name: string; city: string | null; parent_store_id: string | null };
type AgentOption = { user_id: string; display_name: string | null };

const PAGE_SIZE = 20;
const TABS = [["responder", "Responder"], ["aguardando", "Respondidos"], ["pausados", "Pausados"], ["encerrados", "Encerrados"], ["todos", "Todos"]] as const;
const clock = () => Date.now();

export async function OperatorSupportInbox({ client, userId, query }: { client: SupabaseClient; userId: string; query: Record<string, string> }) {
  const list = new URLSearchParams(supportListQuery(new URLSearchParams(query).toString(), true));
  const active = list.get("filtro") ?? "responder";
  const term = list.get("q") ?? "";
  const selectedStore = list.get("loja");
  const category = list.get("categoria");
  const owner = list.get("responsavel");
  const priority = list.get("prioridade");
  let page = storeListPage(list.get("pagina") ?? undefined);
  const load = (at: number) => client.rpc("support_center_page", {
    p_filter: active, p_query: term, p_store_id: selectedStore, p_category: category,
    p_owner: owner === "comigo" ? userId : supportId(owner) ?? null,
    p_unassigned: owner === "sem-responsavel", p_priority: priority, p_page: at, p_page_size: PAGE_SIZE,
  });
  const [initial, storeResult, agentsResult] = await Promise.all([
    load(page),
    client.from("stores").select("id, name, city, parent_store_id").order("name").order("id").limit(500),
    client.from("user_memberships").select("user_id, display_name").eq("role", "operator").eq("active", true).order("display_name").limit(100),
  ]);
  let result = initial;
  const lastPage = Math.max(1, Math.ceil(((initial.data as PageData | null)?.count ?? 0) / PAGE_SIZE));
  if (!initial.error && page > lastPage) { page = lastPage; result = await load(page); }
  const data = result.data as PageData | null;
  const stores = (storeResult.data ?? []) as StoreOption[];
  const agents = (agentsResult.data ?? []) as AgentOption[];
  const team = new Map(agents.map((agent) => [agent.user_id, agent.display_name || "Operador"]));
  const filtersApplied = Boolean(selectedStore || category || owner || priority);
  const href = (nextPage: number, filter = active) => {
    const params = new URLSearchParams(list);
    params.set("filtro", filter);
    if (nextPage > 1) params.set("pagina", String(nextPage)); else params.delete("pagina");
    return `/operador/suporte?${params}`;
  };
  const returnQuery = href(page).split("?")[1] ?? "filtro=responder";
  const create = query.novo === "1" || Boolean(query.solicitacao || query.repasse || query.mensalidade);
  const applicationId = supportId(query.solicitacao);
  const application = applicationId ? await client.from("applications").select("id, protocol, store_id").eq("id", applicationId).maybeSingle<{ id: string; protocol: string; store_id: string }>() : null;
  const now = clock();

  return <div className="osi-page">
    <div className="screen-head"><div className="titles"><h1>Suporte às lojas</h1><p className="lede">Chamados das lojas parceiras, com a conversa no painel ao lado. Loja esperando é venda parada.</p></div><div className="head-actions"><Link className="btn" href="/operador/relatorios/atendimentos">Relatório <ArrowUpRight size={15} aria-hidden="true" /></Link><Link className="btn btn-primary" href={create ? href(page) : `${href(page)}&novo=1#novo`}>{create ? "Voltar à fila" : "Escrever para uma loja"}</Link></div></div>
    {query.aberto && <AdminAlert tone="success">Chamado aberto. A loja foi avisada.</AdminAlert>}
    {query.erro && <AdminAlert tone="danger">Não foi possível concluir a ação. Confira o chamado e tente novamente.</AdminAlert>}
    <AdminPanel title={create ? "Novo chamado" : "Fila de atendimento"} description={create ? "Selecione a loja e explique o que precisa ser resolvido." : "Prazos: crítico em 1 hora, alto em 4 horas e normal em 1 dia útil."} className="osi-panel card">
      {create ? <section id="novo" className="osi-new-ticket">
        {applicationId && !application?.data && <AdminAlert tone="warning">A solicitação vinculada está indisponível. Você ainda pode abrir um chamado geral.</AdminAlert>}
        {application?.data && <p className="osi-link-context">Vinculado à solicitação <strong>{application.data.protocol}</strong>.</p>}
        <SupportTicketForm draftKey={`${userId}:${application?.data?.id ?? "new"}:${returnQuery}`} operator returnQuery={returnQuery}
          stores={stores.map((store) => ({ id: store.id, name: [store.name, store.city, store.parent_store_id && "Filial"].filter(Boolean).join(" · ") }))}
          selectedStore={application?.data?.store_id ?? selectedStore ?? undefined}
          link={application?.data ? { name: "application_id", id: application.data.id } : undefined}
          category={application?.data ? "solicitacao" : undefined} />
      </section> : <>
        <nav className="tabs" aria-label="Filtrar chamados por situação">{[...(active === "abertos" ? [["abertos", "Em andamento"] as const] : []), ...TABS].map(([key, label]) => <Link className={`tab${key === active ? " active" : ""}`} key={key} href={href(1, key)} aria-current={key === active ? "page" : undefined}>{label}<span className="t-count">{data?.counts[key] ?? 0}</span></Link>)}</nav>
        <form method="get" action="/operador/suporte" className="osi-search" role="search">
          <input type="hidden" name="filtro" value={active} />
          <label><span className="screen-reader-only">Buscar loja ou protocolo</span><input type="search" name="q" maxLength={100} defaultValue={term} placeholder="Loja ou protocolo" /></label>
          <details className="osi-filter" open={filtersApplied}><summary className="a2-button is-secondary">Filtros{filtersApplied && <AdminBadge tone="info">Aplicados</AdminBadge>}</summary>
            <div className="osi-filter-grid">
              <label>Loja ou filial<select name="loja" defaultValue={selectedStore ?? ""}><option value="">Todas</option>{stores.map((store) => <option key={store.id} value={store.id}>{[store.name, store.city, store.parent_store_id && "Filial"].filter(Boolean).join(" · ")}</option>)}</select></label>
              <label>Categoria<select name="categoria" defaultValue={category ?? ""}><option value="">Todas</option>{Object.entries(SUPPORT_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
              <label>Responsável<select name="responsavel" defaultValue={owner ?? ""}><option value="">Todos</option><option value="comigo">Comigo</option><option value="sem-responsavel">Sem responsável</option>{agents.filter((agent) => agent.user_id !== userId).map((agent) => <option key={agent.user_id} value={agent.user_id}>{agent.display_name || "Operador"}</option>)}</select></label>
              <label>Prioridade<select name="prioridade" defaultValue={priority ?? ""}><option value="">Todas</option>{Object.entries(SUPPORT_PRIORITIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            </div><button className="a2-button is-primary" type="submit">Aplicar filtros</button>
          </details>
          <button className="a2-button is-primary" type="submit">Buscar</button>
          {(term || filtersApplied) && <Link className="osi-clear" href={`/operador/suporte?filtro=${active}`}>Limpar</Link>}
        </form>
        {result.error ? <AdminAlert tone="danger">Não foi possível carregar os chamados.</AdminAlert> : !data?.items.length ? <AdminEmpty title="Nenhum chamado nesta fila" description={term || filtersApplied ? "Ajuste ou limpe os filtros para ampliar a busca." : "Os novos chamados das lojas aparecerão aqui."} /> : <>
          <p className="osi-count">{data.count} {data.count === 1 ? "chamado" : "chamados"}</p>
          <AdminTable label="Chamados de suporte">
            <thead><tr><th>Chamado</th><th>Loja</th><th>Responsável</th><th>Prazo e situação</th><th>Atualizado</th></tr></thead>
            <tbody>{data.items.map((ticket) => {
              const severity = supportPriority(ticket.priority);
              const late = ticket.response_due_at ? deadlineStatus(Date.parse(ticket.response_due_at), now).late : false;
              const state = ticket.status === "closed" ? "Encerrado" : ticket.status === "open" ? "Aguardando atendimento" : ticket.requested_reply_at === ticket.last_message_at ? "Aguardando loja" : "Respondido";
              const threadHref = `/operador/suporte/${ticket.id}?${new URLSearchParams({ retorno: returnQuery })}`;
              return <tr key={ticket.id}>
                <td><Link className="osi-subject" href={threadHref}><strong>{ticket.subject}</strong><small>{supportProtocol(ticket.id)}{ticket.protocol ? ` · ${ticket.protocol}` : ""} · {SUPPORT_CATEGORIES[ticket.category]}</small></Link>{ticket.unread && <AdminBadge tone="info">Nova mensagem</AdminBadge>}</td>
                <td>{[ticket.store_name, ticket.store_city, ticket.parent_name && `Rede ${ticket.parent_name}`].filter(Boolean).join(" · ")}</td>
                <td>{ticket.assignee_id === userId ? "Você" : ticket.assignee_id ? team.get(ticket.assignee_id) ?? "Equipe" : "Sem responsável"}</td>
                <td><div className="osi-status-stack"><AdminBadge tone={ticket.status === "closed" ? "neutral" : ticket.status === "open" ? "warning" : "success"}>{state}</AdminBadge>{severity && severity !== "normal" && <AdminBadge tone={severity === "critica" ? "danger" : "warning"}>{SUPPORT_PRIORITIES[severity]}</AdminBadge>}{ticket.paused && ticket.paused_until && <span className="osi-muted">Pausado até {formatDateTime(ticket.paused_until)}</span>}{ticket.status === "open" && !ticket.paused && ticket.response_due_at && <span className={late ? "osi-late" : "osi-muted"}>Prazo {formatDateTime(ticket.response_due_at)}</span>}</div></td>
                <td><time dateTime={ticket.last_message_at}>{waitLabel(ticket.last_message_at, now)}</time><small>{formatDateTime(ticket.last_message_at)}</small></td>
              </tr>;
            })}</tbody>
          </AdminTable>
          <AdminPagination page={page} count={data.count} pageSize={PAGE_SIZE} href={(next) => href(next)} label="Páginas dos chamados" />
        </>}
      </>}
    </AdminPanel>
  </div>;
}
