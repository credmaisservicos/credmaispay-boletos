import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { csvDateTime, auditedCsvResponse } from "@/lib/csv";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";
import { AUDIT_EVENT_LABELS } from "@/lib/ui/labels";
import { AUDIT_GROUPS, auditGroupTypes, isAuditGroup } from "@/lib/operator/audit-groups";
import { auditFinancialTypes, auditReferenceFilter, readAuditFinancialScope, readAuditReference } from "../financial-scope";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Audit trail as CSV (same filters as the page, up to 10 000 events; operator session + RLS). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "admin")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const params = new URL(request.url).searchParams;
  const store = params.get("loja"), type = params.get("tipo"), from = params.get("de"), to = params.get("ate"), person = params.get("pessoa"), group = params.get("grupo");
  const focus = readAuditFinancialScope(params.get("foco"));
  const reference = readAuditReference(params.get("referencia"));
  if ((params.get("foco") && !focus) || (params.get("referencia") && !reference)) return new Response("Recorte financeiro inválido.", { status: 400 });
  const financial = Boolean(focus || group === "dinheiro" || reference);
  // Paged reads: one request returns at most 1000 rows.
  const { data, error } = await selectAllPages<{ store_id: string | null; application_id: string | null; actor_id: string | null; event_type: string; details: unknown; created_at: string }>((start, end) => {
    let query = context.client.from("audit_events").select("store_id, application_id, actor_id, event_type, details, created_at");
    if (store && /^[0-9a-f-]{36}$/i.test(store)) query = query.eq("store_id", store);
    const knownType = type && Object.hasOwn(AUDIT_EVENT_LABELS, type) ? type : null;
    if (knownType) query = query.eq("event_type", knownType);
    if (financial) query = query.in("event_type", auditFinancialTypes(focus));
    else if (!knownType && isAuditGroup(group) && AUDIT_GROUPS.some((item) => item.key === group)) query = query.in("event_type", auditGroupTypes(group));
    if (reference) query = query.or(auditReferenceFilter(reference));
    if (person && /^[0-9a-f-]{36}$/i.test(person)) query = query.eq("actor_id", person);
    if (from && DAY.test(from)) query = query.gte("created_at", `${from}T00:00:00-03:00`);
    if (to && DAY.test(to)) query = query.lte("created_at", `${to}T23:59:59.999999-03:00`);
    return query.order("created_at", { ascending: false }).order("id").range(start, end);
  }, 10_000);
  if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const rows = data ?? [];
  const [{ data: stores }, { data: apps }] = await Promise.all([
    selectByIds<{ id: string; name: string }>(context.client, "stores", "id, name", rows.flatMap((row) => row.store_id ? [row.store_id] : [])),
    selectByIds<{ id: string; protocol: string }>(context.client, "applications", "id, protocol", rows.flatMap((row) => row.application_id ? [row.application_id] : [])),
  ]);
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const protocol = new Map(apps.map((row) => [row.id, row.protocol]));
  return auditedCsvResponse(context.client, request, "operador/auditoria", financial ? "historico-financeiro.csv" : "auditoria.csv", ["Data", "Evento", "Código", "Loja", "Protocolo", "Usuário (ID)", "Detalhes"],
    rows.map((row) => [csvDateTime(row.created_at), AUDIT_EVENT_LABELS[row.event_type] ?? row.event_type, row.event_type, row.store_id ? storeName.get(row.store_id) ?? "" : "CredMaisPay", row.application_id ? protocol.get(row.application_id) ?? "" : "", row.actor_id ?? "sistema", JSON.stringify(row.details ?? {})]));
}
