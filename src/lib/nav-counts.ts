import type { SupabaseClient } from "@supabase/supabase-js";
import { loadAccessReview } from "@/lib/access-review";

/** Pending items per menu page, counted with the signed-in user's client (RLS decides what each one sees). */
export type NavCounts = Record<string, number>;

const count = async (query: PromiseLike<{ count: number | null }>) => (await query).count ?? 0;

/** Rows returned by an RPC, or none when it fails (a badge must never break the page). */
const rpcRows = async (query: PromiseLike<{ data: unknown }>) => { try { const { data } = await query; return Array.isArray(data) ? data : []; } catch { return []; } };

export async function loadOperatorCounts(client: SupabaseClient, userId: string, administrator = false): Promise<NavCounts> {
  const head = { count: "exact" as const, head: true };
  const now = new Date().toISOString();
  const [fila, filaInbox, tickets, requests, cancellations, tasks, contracts, failedPayouts, advances, lgpd, messages, reconciliation, prospects, identities, staleContracts, review] = await Promise.all([
    count(client.from("applications").select("id", head).in("status", ["submitted", "in_review", "needs_information"])),
    count(client.from("applications").select("id", head).eq("status", "submitted")),
    count(client.from("support_tickets").select("id", head).eq("status", "open").or(`paused_until.is.null,paused_until.lte.${now}`)),
    count(client.from("customer_requests").select("id", head).eq("status", "open")),
    count(client.from("sale_cancellation_requests").select("id", head).eq("status", "pending")),
    count(client.from("operator_tasks").select("id", head).or(`assignee_id.eq.${userId},and(assignee_id.is.null,created_by.eq.${userId})`).is("done_at", null).lte("due_at", new Date().toISOString())),
    count(client.from("sale_contracts").select("sale_id", head).eq("status", "pending")),
    count(client.from("store_payouts").select("id", head).eq("status", "failed")),
    count(client.from("store_payouts").select("id", head).eq("source", "advance").eq("status", "awaiting_approval")),
    count(client.from("lgpd_requests").select("id", head).eq("status", "open")),
    rpcRows(client.rpc("operator_inbox_messages")),
    rpcRows(client.rpc("operator_reconciliation_summary")),
    count(client.from("operator_prospects").select("id", head).not("stage", "in", "(closed,lost)").lte("next_contact_on", new Intl.DateTimeFormat("en-CA", {timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()))),
    rpcRows(client.rpc("list_contract_identity_reviews")),
    count(client.from("sale_contracts").select("sale_id", head).eq("status", "pending").lte("created_at", new Date(Date.parse(now) - 172_800_000).toISOString())),
    administrator ? loadAccessReview(client, "operator") : null,
  ]);
  // Same source rules as the inbox; badges count all records, while the inbox identifies its loaded source limits.
  const money = (reconciliation as { kind: string; item_count: number }[]).filter((row) => row.kind !== "payout_stuck").reduce((sum, row) => sum + Number(row.item_count), 0);
  const inbox = filaInbox + tickets + requests + messages.length + cancellations + tasks + failedPayouts + advances + lgpd + money + prospects + identities.length + staleContracts;
  return {
    "/operador/caixa": inbox, "/operador/identidade": identities.length, "/operador/pendencias": tasks, "/operador/fila": fila, "/operador/repasses": failedPayouts + advances,
    "/operador/suporte": tickets, "/operador/atendimentos": requests, "/operador/cancelamentos": cancellations, "/operador/contratos": contracts,
    "/operador/equipe": review?.due ? 1 : 0,
  };
}

export async function loadStoreCounts(client: SupabaseClient, storeId: string, administrator = false): Promise<NavCounts> {
  const [forms, { data: actions }, { data: commercial }, review] = await Promise.all([
    count(client.from("pre_applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("status", "new")),
    // Requests waiting for the store: information asked or approval still valid (expired approvals left out).
    client.rpc("store_pending_actions", { p_store_id: storeId }),
    client.rpc("store_commercial_alerts"),
    administrator ? loadAccessReview(client, "store") : null,
  ]);
  return { "/loja/fichas": forms, "/loja/solicitacoes": Number(actions ?? 0), "/loja/orcamentos": Number(commercial?.total ?? 0), "/loja/equipe": review?.due ? 1 : 0 };
}
