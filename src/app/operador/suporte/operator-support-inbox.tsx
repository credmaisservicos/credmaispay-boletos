import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { manageSupportCase } from "@/app/actions/operations";
import { SupportThread } from "@/components/support";
import { Icon } from "@/components/op/icon";
import { supportId, supportListQuery, supportProtocol } from "@/lib/support-form-state";
import { SUPPORT_CATEGORIES } from "@/lib/support-form-state";
import { waitLabel } from "@/lib/ui/labels";

type TicketRow = {
  id: string;
  subject: string;
  status: string;
  category: keyof typeof SUPPORT_CATEGORIES;
  store_name: string | null;
  parent_name: string | null;
  store_city: string | null;
  protocol: string | null;
  last_message_at: string;
  requested_reply_at: string | null;
  assignee_id: string | null;
  priority: string;
  unread: boolean;
  paused: boolean;
  paused_until: string | null;
  response_due_at?: string | null;
};
type PageData = { items: TicketRow[]; count: number; counts: Record<string, number> };

const PAGE_SIZE = 20;
const TABS = [
  ["responder", "Responder"],
  ["aguardando", "Respondidos"],
  ["pausados", "Pausados"],
  ["encerrados", "Encerrados"],
  ["todos", "Todos"],
] as const;

function waitingMinutes(iso: string) {
  return Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
}

function Sla({ at }: { at: string }) {
  const minutes = waitingMinutes(at);
  const cls = minutes >= 60 ? "sla-bad" : minutes >= 30 ? "sla-warn" : "sla-ok";
  return (
    <span className={`sla ${cls}`}>
      <Icon name="clock" size={12} />
      esperando {waitLabel(at)}
    </span>
  );
}

function MoreMenu({ ticket, returnQuery, priority }: { ticket: TicketRow; returnQuery: string; priority: string }) {
  const open = `/operador/suporte?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(returnQuery)), abrir: ticket.id })}`;
  return (
    <details className="op-menu">
      <summary className="btn btn-sm">
        Mais <Icon name="chevD" size={13} />
      </summary>
      <div className="menu">
        {priority !== "critica" && (
          <form action={manageSupportCase}>
            <input type="hidden" name="ticket_id" value={ticket.id} />
            <input type="hidden" name="return_query" value={returnQuery} />
            <button type="submit" name="operation" value="escalonar">
              <Icon name="star" size={14} />
              Priorizar para hoje
            </button>
          </form>
        )}
        <Link href={open}>
          <Icon name="message" size={14} />
          Abrir conversa
        </Link>
        <Link href={`/operador/suporte/${ticket.id}?${new URLSearchParams({ retorno: returnQuery, anexo: "abrir" })}#conversa`}>
          <Icon name="paperclip" size={14} />
          Anexar arquivo
        </Link>
      </div>
    </details>
  );
}

function Status({ ticket }: { ticket: TicketRow }) {
  const label =
    ticket.status === "closed"
      ? "Encerrado"
      : ticket.status === "open"
        ? "Aguardando resposta"
        : ticket.requested_reply_at === ticket.last_message_at
          ? "Aguardando resposta"
          : "Em conversa";
  return (
    <span className={`badge ${ticket.status === "closed" ? "b-gray" : ticket.status === "open" ? "b-orange" : "b-blue"}`}>{label}</span>
  );
}

export async function OperatorSupportInbox({
  client,
  userId,
  query,
}: {
  client: SupabaseClient;
  userId: string;
  query: Record<string, string>;
}) {
  const list = new URLSearchParams(supportListQuery(new URLSearchParams(query).toString(), true));
  const active = list.get("filtro") ?? "responder";
  const term = list.get("q") ?? "";
  const page = Math.max(1, Number(list.get("pagina")) || 1);
  const load = (at: number) =>
    client.rpc("support_center_page", {
      p_filter: active,
      p_query: term,
      p_store_id: list.get("loja"),
      p_category: list.get("categoria"),
      p_owner: list.get("responsavel") === "comigo" ? userId : (supportId(list.get("responsavel")) ?? null),
      p_unassigned: list.get("responsavel") === "sem-responsavel",
      p_priority: list.get("prioridade"),
      p_page: at,
      p_page_size: PAGE_SIZE,
    });
  const initial = await load(page);
  const data = initial.data as PageData | null;
  const items = data?.items ?? [];
  const returnQuery = supportListQuery(list.toString(), true);
  const href = (next: number) => {
    const params = new URLSearchParams(list);
    if (next > 1) params.set("pagina", String(next));
    else params.delete("pagina");
    return `/operador/suporte?${params}`;
  };
  const opened = supportId(query.abrir);
  const selected = opened ? items.find((item) => item.id === opened) : null;
  const closeHref = href(page);
  const tabHref = (key: string) => {
    const params = new URLSearchParams(list);
    params.set("filtro", key);
    params.delete("pagina");
    return `/operador/suporte?${params}`;
  };
  return (
    <div>
      <div className="screen-head">
        <div className="titles">
          <h1>Suporte às lojas</h1>
          <div className="lede">Chamados das lojas parceiras, com a conversa no painel ao lado. Loja esperando é venda parada.</div>
        </div>
        <div className="head-actions">
          <Link className="btn" href="/operador/respostas">
            <Icon name="message" size={15} />
            Respostas prontas
          </Link>
        </div>
      </div>
      <div className="card">
        <div className="toolbar">
          <span style={{ flex: 1 }} />
          <form className="search-box" method="get">
            <Icon name="search" size={15} />
            <input className="input" type="search" name="q" defaultValue={term} placeholder="Nome ou assunto" aria-label="Buscar suporte" />
            <button className="btn btn-sm" type="submit">
              Buscar
            </button>
          </form>
        </div>
        <nav className="tabs" aria-label="Situação dos chamados">
          {TABS.map(([key, label]) => (
            <Link className={`tab${key === active ? " active" : ""}`} key={key} href={tabHref(key)}>
              {label}
              {data?.counts[key] != null && <span className="t-count">{data.counts[key]}</span>}
            </Link>
          ))}
        </nav>
        {initial.error ? (
          <div className="empty">
            <div className="e-icon">
              <Icon name="inbox" size={26} />
            </div>
            <h3>Não foi possível carregar os chamados</h3>
            <p>Tente atualizar esta fila novamente.</p>
          </div>
        ) : !items.length ? (
          <div className="empty">
            <div className="e-icon">
              <Icon name="inbox" size={26} />
            </div>
            <h3>Nenhum chamado nesta fila</h3>
            <p>Quando uma loja abrir um chamado, a conversa aparece aqui.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <caption className="screen-reader-only">Chamados de suporte</caption>
              <thead>
                <tr>
                  <th>Loja</th>
                  <th>Esperando</th>
                  <th>Situação</th>
                  <th className="r">Ação</th>
                </tr>
              </thead>
              <tbody>
                {items.map((ticket) => (
                  <tr key={ticket.id}>
                    <td>
                      <Link className="cell-main" href={`${closeHref}${closeHref.includes("?") ? "&" : "?"}abrir=${ticket.id}`}>
                        {ticket.parent_name ? `${ticket.parent_name} · ${ticket.store_name ?? "Loja"}` : (ticket.store_name ?? "Loja")}
                      </Link>
                      <div className="cell-sub">“{ticket.subject}”</div>
                    </td>
                    <td>
                      <Sla at={ticket.last_message_at} />
                    </td>
                    <td>
                      <Status ticket={ticket} />
                      {ticket.unread && <div className="cell-sub">Nova mensagem</div>}
                    </td>
                    <td className="r">
                      <div className="row-actions">
                        <form action={manageSupportCase}>
                          <input type="hidden" name="ticket_id" value={ticket.id} />
                          <input type="hidden" name="return_query" value={returnQuery} />
                          <button className="btn btn-sm" type="submit" name="operation" value="escalonar">
                            <Icon name="star" size={13} />
                            {ticket.priority === "critica" ? "Priorizada" : "Priorizar"}
                          </button>
                        </form>
                        <Link
                          className="btn btn-sm btn-primary"
                          href={`${closeHref}${closeHref.includes("?") ? "&" : "?"}abrir=${ticket.id}`}
                        >
                          Responder
                        </Link>
                        <MoreMenu ticket={ticket} returnQuery={returnQuery} priority={ticket.priority} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {selected && (
        <>
          <Link className="overlay open" href={closeHref} aria-label="Fechar chamado" />
          <aside className="drawer open" role="dialog" aria-modal="true" aria-label={`Chamado ${selected.subject}`}>
            <div className="drawer-head">
              <div>
                <h2>{selected.subject}</h2>
                <p>
                  {selected.store_name ?? "Loja"} · {supportProtocol(selected.id)}
                </p>
                <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                  <Status ticket={selected} />
                  <Sla at={selected.last_message_at} />
                </div>
              </div>
              <Link className="btn btn-ghost" href={closeHref} aria-label="Fechar">
                ×
              </Link>
            </div>
            <div className="drawer-body">
              <div className="d-section">
                <SupportThread
                  client={client}
                  area="operator"
                  id={selected.id}
                  query={{ ...query, retorno: returnQuery }}
                  userId={userId}
                />
              </div>
            </div>
          </aside>
        </>
      )}
    </div>
  );
}
