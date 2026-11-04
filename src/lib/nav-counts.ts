import type { SupabaseClient } from "@supabase/supabase-js";

/** Pending items per menu page, counted with the signed-in user's client (RLS decides what each one sees). */
export type NavCounts = Record<string, number>;

const count = async (query: PromiseLike<{ count: number | null }>) => (await query).count ?? 0;

export async function loadOperatorCounts(client: SupabaseClient, userId: string): Promise<NavCounts> {
  const head = { count: "exact" as const, head: true };
  const [fila, tickets, requests, cancellations, tasks, contracts] = await Promise.all([
    count(client.from("applications").select("id", head).eq("status", "submitted")),
    count(client.from("support_tickets").select("id", head).neq("status", "closed")),
    count(client.from("customer_requests").select("id", head).eq("status", "open")),
    count(client.from("sale_cancellation_requests").select("id", head).eq("status", "pending")),
    count(client.from("operator_tasks").select("id", head).eq("created_by", userId).is("done_at", null).lte("due_at", new Date().toISOString())),
    count(client.from("sale_contracts").select("sale_id", head).eq("status", "pending")),
  ]);
  return {
    "/operador/caixa": tickets + requests + cancellations, "/operador/tarefas": tasks, "/operador/fila": fila,
    "/operador/suporte": tickets, "/operador/atendimentos": requests, "/operador/cancelamentos": cancellations, "/operador/contratos": contracts,
  };
}

export async function loadStoreCounts(client: SupabaseClient, storeId: string): Promise<NavCounts> {
  const [forms, { data: actions }] = await Promise.all([
    count(client.from("pre_applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("status", "new")),
    // Requests waiting for the store: information asked or approval still valid (expired approvals left out).
    client.rpc("store_pending_actions", { p_store_id: storeId }),
  ]);
  return { "/loja/fichas": forms, "/loja/solicitacoes": Number(actions ?? 0) };
}
