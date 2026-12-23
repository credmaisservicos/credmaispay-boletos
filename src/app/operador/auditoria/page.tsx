import Link from "next/link";
import { AdminAlert, AdminEmpty, AdminHeading, AdminPagination, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { AUDIT_GROUPS, auditGroupTypes, isAuditGroup } from "@/lib/operator/audit-groups";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { groupByDay } from "@/lib/operator/system-module";
import { AUDIT_EVENT_LABELS, formatCents, formatDay } from "@/lib/ui/labels";
import { auditFinancialTypes, auditReferenceFilter, readAuditFinancialScope, readAuditReference } from "./financial-scope";
import "./operator-audit.css";

const PAGE_SIZE = 40;
const DETAIL_LABELS: Record<string, string> = {
  reason: "Motivo",
  note: "Observação",
  method: "Forma",
  paid_on: "Pago em",
  installment_number: "Parcela",
  payout_cents: "Repasse",
  expected_cents: "Esperado",
  received_cents: "Recebido",
  role: "Perfil",
  active: "Ativo",
  amount_cents: "Valor registrado",
  previous_amount_cents: "Valor anterior",
  due_on: "Vencimento",
  previous_due_on: "Vencimento anterior",
  previous_status: "Status anterior",
  restored_status: "Status após a revisão",
  outcome: "Resultado",
  evidence: "Evidência",
  resolution: "Tratamento registrado",
  by: "Por",
  registered_by: "Registrado por",
  cancelled_installments: "Parcelas canceladas",
};
const timeFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

/** Filter options grouped by area (prefix before the dot), labels in Portuguese. */
const TYPE_OPTIONS = Object.entries(
  Object.entries(AUDIT_EVENT_LABELS).reduce<Record<string, [string, string][]>>((groups, [key, label]) => {
    const area = key.split(".")[0].replace(/_/g, " ");
    (groups[area] ??= []).push([key, label]);
    return groups;
  }, {}),
)
  .sort(([a], [b]) => a.localeCompare(b, "pt-BR"))
  .map(
    ([area, options]) => [area.charAt(0).toUpperCase() + area.slice(1), options.sort((a, b) => a[1].localeCompare(b[1], "pt-BR"))] as const,
  );

function detailText(details: unknown) {
  if (!details || typeof details !== "object") return "";
  return (
    Object.entries(details as Record<string, unknown>)
      // Advance model: one advance per sale, so an installment write-off carries no payout of its own.
      .filter(
        ([key, value]) =>
          DETAIL_LABELS[key] && value !== null && value !== "" && !(key === "payout_cents" && "installment_number" in (details as object)),
      )
      .map(
        ([key, value]) =>
          `${DETAIL_LABELS[key]}: ${key.endsWith("_cents") ? formatCents(Number(value)) : typeof value === "boolean" ? (value ? "sim" : "não") : String(value)}`,
      )
      .join(" · ")
  );
}

export default async function OperatorAuditPage({
  searchParams,
}: {
  searchParams: Promise<{
    loja?: string;
    tipo?: string;
    de?: string;
    ate?: string;
    pagina?: string;
    pessoa?: string;
    grupo?: string;
    foco?: string;
    referencia?: string;
  }>;
}) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const storeId = params.loja && /^[0-9a-f-]{36}$/i.test(params.loja) ? params.loja : "";
  const type = params.tipo && Object.hasOwn(AUDIT_EVENT_LABELS, params.tipo) ? params.tipo : "";
  const from = params.de && /^\d{4}-\d{2}-\d{2}$/.test(params.de) ? params.de : "";
  const to = params.ate && /^\d{4}-\d{2}-\d{2}$/.test(params.ate) ? params.ate : "";
  const page = Math.max(1, Math.min(500, Number.parseInt(params.pagina ?? "1", 10) || 1));
  const person = params.pessoa && /^[0-9a-f-]{36}$/i.test(params.pessoa) ? params.pessoa : "";
  const focus = readAuditFinancialScope(params.foco);
  const reference = readAuditReference(params.referencia);
  const invalidFinancialScope = Boolean((params.foco && !focus) || (params.referencia && !reference));
  const financial = Boolean(focus || params.grupo === "dinheiro" || reference || invalidFinancialScope);
  const group = financial
    ? "dinheiro"
    : !type && isAuditGroup(params.grupo) && AUDIT_GROUPS.some((item) => item.key === params.grupo)
      ? params.grupo
      : "";

  let query = client
    .from("audit_events")
    .select("id, store_id, application_id, actor_id, event_type, details, created_at", { count: "exact" });
  if (storeId) query = query.eq("store_id", storeId);
  if (type) query = query.eq("event_type", type);
  const financialTypes = financial ? new Set(auditFinancialTypes(focus)) : null;
  if (financialTypes) query = query.in("event_type", [...financialTypes]);
  else if (group) query = query.in("event_type", auditGroupTypes(group));
  if (reference) query = query.or(auditReferenceFilter(reference));
  if (person) query = query.eq("actor_id", person);
  if (from) query = query.gte("created_at", `${from}T00:00:00-03:00`);
  if (to) query = query.lte("created_at", `${to}T23:59:59.999999-03:00`);
  const [{ data: events, count, error }, { data: stores }, { data: emails }, { data: team }] = await Promise.all([
    invalidFinancialScope
      ? Promise.resolve({ data: null, count: null, error: { message: "Recorte financeiro inválido." } })
      : query
          .order("created_at", { ascending: false })
          .order("id")
          .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    loadOperatorStoreOptions(client),
    storeId ? client.rpc("store_member_emails", { p_store_id: storeId }) : Promise.resolve({ data: [] }),
    client.rpc("operator_team"),
  ]);
  const storeName = new Map((stores ?? []).map((store) => [store.id, store.name as string]));
  // Store members (when a store is chosen) and the operator team, so operator actions show an e-mail too.
  const emailById = new Map(
    [...((team ?? []) as { user_id: string; email: string }[]), ...((emails ?? []) as { user_id: string; email: string }[])].map((row) => [
      row.user_id,
      row.email,
    ]),
  );
  const filters = { loja: storeId, tipo: type, grupo: group, de: from, ate: to, pessoa: person, foco: focus ?? "", referencia: reference };
  const filterHref = (overrides: Partial<typeof filters> = {}) => {
    const search = new URLSearchParams(Object.entries({ ...filters, ...overrides }).filter(([, value]) => value));
    return search.size ? `/operador/auditoria?${search}` : "/operador/auditoria";
  };
  const groupHref = (nextGroup: string) =>
    filterHref({
      grupo: nextGroup,
      tipo: "",
      foco: nextGroup === "dinheiro" ? (focus ?? "") : "",
      referencia: nextGroup === "dinheiro" ? reference : "",
    });
  const pageHref = (target: number) => {
    const search = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    if (target > 1) search.set("pagina", String(target));
    const value = search.toString();
    return value ? `/operador/auditoria?${value}` : "/operador/auditoria";
  };
  const timeline = groupByDay(events ?? [], (event) => event.created_at);
  const exportHref = `/operador/auditoria/exportar?${new URLSearchParams(Object.entries(filters).filter(([, value]) => value))}`;

  return (
    <AdminScreen>
      <AdminHeading
        title="Auditoria"
        description="Quem fez o quê e quando — incluindo acessos a documentos de clientes. Nada aqui pode ser editado ou apagado."
        actions={
          operatorCan(membership.operator_role, "admin") ? (
            <a className="btn" href={exportHref}>
              Exportar registro
            </a>
          ) : undefined
        }
      />
      <AdminPanel title="Refinar consulta">
        <form method="get" action="/operador/auditoria" className="audit-filter-form">
          <input type="hidden" name="grupo" value={group} />
          {focus && <input type="hidden" name="foco" value={focus} />}
          <div className="audit-filter-grid">
            <label>
              Loja
              <select name="loja" defaultValue={storeId}>
                <option value="">Todas</option>
                {(stores ?? []).map((store) => (
                  <option key={store.id} value={store.id}>
                    {store.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Tipo
              <select name="tipo" defaultValue={type}>
                <option value="">Todos</option>
                {TYPE_OPTIONS.flatMap(([, options]) =>
                  options.map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  )),
                )}
              </select>
            </label>
            <label>
              De
              <input type="date" name="de" defaultValue={from} />
            </label>
            <label>
              Até
              <input type="date" name="ate" defaultValue={to} />
            </label>
            <label>
              Pessoa
              <select name="pessoa" defaultValue={person}>
                <option value="">Todas</option>
                {((team ?? []) as { user_id: string; email: string }[]).map((member) => (
                  <option key={member.user_id} value={member.user_id}>
                    {member.email}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Referência
              <input name="referencia" defaultValue={reference ?? ""} maxLength={120} placeholder="ID ou referência" />
            </label>
          </div>
          <div className="inline-actions">
            <button className="btn" type="submit">
              Aplicar filtros
            </button>
            <Link className="btn" href="/operador/auditoria">
              Limpar
            </Link>
          </div>
        </form>
        <nav className="tabs audit-area-tabs" aria-label="Área da auditoria">
          <Link href={groupHref("")} className={!group ? "tab active" : "tab"}>
            Todas as áreas
          </Link>
          {AUDIT_GROUPS.map((item) => (
            <Link key={item.key} href={groupHref(item.key)} className={group === item.key ? "tab active" : "tab"}>
              {item.key === "dinheiro" ? "Financeiro" : item.label}
            </Link>
          ))}
        </nav>
      </AdminPanel>
      <AdminPanel title="Linha do tempo" description={error || count === null ? "Contagem indisponível" : `${count} evento(s)`}>
        {error ? (
          <AdminAlert tone="danger">Não foi possível carregar a auditoria.</AdminAlert>
        ) : timeline.length === 0 ? (
          <AdminEmpty title="Nenhum evento registrado ainda" />
        ) : (
          <div className="audit-timeline">
            {timeline.map((day) => (
              <section key={day.day} className="audit-day">
                <header>
                  <h3>{formatDay(day.day)}</h3>
                </header>
                <ol>
                  {day.rows.map((event) => (
                    <li key={event.id}>
                      <time>{timeFormat.format(new Date(event.created_at))}</time>
                      <div className="audit-event-copy">
                        <strong>{AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}</strong>
                        <p>
                          {event.actor_id
                            ? (emailById.get(event.actor_id) ?? `Usuário …${String(event.actor_id).slice(-6)}`)
                            : "Sistema / banco"}
                          {event.store_id ? ` · ${storeName.get(event.store_id) ?? "Loja"}` : ""}
                        </p>
                        {detailText(event.details) && <small>{detailText(event.details)}</small>}
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
        <AdminPagination page={page} count={count ?? 0} pageSize={PAGE_SIZE} href={pageHref} label="Paginação da auditoria" />
      </AdminPanel>
    </AdminScreen>
  );
}
