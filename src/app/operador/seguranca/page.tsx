import Link from "next/link";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { selectByIds } from "@/lib/queries/batch";
import { percentText } from "@/lib/billing/late-charges";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { describeSettingsChange } from "@/lib/operator/setting-labels";

const SECURITY_TYPES: Record<string, string> = { "settings.changed": "Configuração alterada", "sessions.ended": "Sessões encerradas", "lgpd.anonymized": "Dados anonimizados (LGPD)" };
const AUDIT_TYPES: Record<string, string> = { "installment.paid_manual": "Baixa manual", "installment.cancelled": "Parcela cancelada", "installment.written_off": "Baixa como perda", "store.fees_changed": "Condições da loja alteradas" };
const TYPES = { ...SECURITY_TYPES, ...AUDIT_TYPES };
const LIMIT = 200;

type Row = { id: string; created_at: string; actor_id: string | null; event_type: string; store_id: string | null; application_id?: string | null; target_user_id?: string | null; details: Record<string, unknown> | null };

const bps = (input: unknown) => input === null || input === undefined ? "padrão" : percentText(Number(input));
const cents = (input: unknown) => input === null || input === undefined ? "padrão" : formatCents(Number(input));

function describe(row: Row, who: (id: string | null | undefined) => string) {
  const details = row.details ?? {};
  const part = (label: string, key: string, format: (input: unknown) => string = String) => details[key] === undefined || details[key] === null || details[key] === "" ? [] : [`${label} ${format(details[key])}`];
  switch (row.event_type) {
    case "settings.changed": return describeSettingsChange(details);
    case "sessions.ended": return `De ${who(row.target_user_id)} · ${Number(details.sessions ?? 0)} sessão(ões)`;
    case "lgpd.anonymized": return `${Number(details.records ?? 0)} cadastro(s) anonimizado(s)`;
    case "store.fees_changed": return `Comissão ${bps(details.commission_from)} → ${bps(details.commission_to)} · mensalidade ${cents(details.monthly_fee_from)} → ${cents(details.monthly_fee_to)}`;
    default: return [...part("Parcela", "installment_number"), ...part("Valor", "amount_cents", (input) => formatCents(Number(input))), ...part("Recebido", "received_cents", (input) => formatCents(Number(input))), ...part("Pago em", "paid_on"), ...part("Motivo", "reason"), ...part("Observação", "note")].join(" · ");
  }
}

/** Sensitive actions: settings changes, sessions ended, anonymizations, manual payments, cancellations, write-offs and store fee changes. */
export default async function OperatorSecurityPage({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const type = params.tipo && TYPES[params.tipo] ? params.tipo : "";
  const wantsSecurity = !type || Boolean(SECURITY_TYPES[type]);
  const wantsAudit = !type || Boolean(AUDIT_TYPES[type]);
  const [security, audit, { data: team }] = await Promise.all([
    wantsSecurity ? client.from("security_events").select("id, created_at, actor_id, event_type, store_id, target_user_id, details").in("event_type", type ? [type] : Object.keys(SECURITY_TYPES)).order("created_at", { ascending: false }).limit(LIMIT) : Promise.resolve({ data: [], error: null }),
    wantsAudit ? client.from("audit_events").select("id, created_at, actor_id, event_type, store_id, application_id, details").in("event_type", type ? [type] : Object.keys(AUDIT_TYPES)).order("created_at", { ascending: false }).limit(LIMIT) : Promise.resolve({ data: [], error: null }),
    client.rpc("operator_team"),
  ]);
  const rows = [...((security.data ?? []) as Row[]), ...((audit.data ?? []) as Row[])].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, LIMIT);
  const { data: stores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", rows.flatMap((row) => row.store_id ? [row.store_id] : []));
  const storeName = new Map(stores.map((store) => [store.id, store.name]));
  const emailById = new Map(((team ?? []) as { user_id: string; email: string }[]).map((member) => [member.user_id, member.email]));
  const who = (id: string | null | undefined) => !id ? "Sistema / banco" : emailById.get(id) ?? `Usuário …${id.slice(-6)}`;
  const hrefFor = (key: string) => key ? `/operador/seguranca?tipo=${encodeURIComponent(key)}` : "/operador/seguranca";

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Sistema</p><h1>Segurança</h1><p>Ações sensíveis: configurações alteradas, sessões encerradas, anonimizações, baixas manuais, cancelamentos, baixas como perda e condições de loja. Administradores recebem um aviso a cada uma.</p></div></div>
    <ul className="sec-tiles">{Object.entries(TYPES).map(([key, label]) => { const list = rows.filter((row) => row.event_type === key); return <li key={key}><Link href={hrefFor(key)} className={`sec-tile${list.length ? " has-events" : ""}`} aria-current={type === key ? "true" : undefined}><small>{label}</small><strong>{list.length}</strong><span>{list[0] ? `Última: ${formatDateTime(list[0].created_at)}` : "Nenhuma registrada"}</span></Link></li>; })}</ul>
    {type && <p className="form-microcopy mb-2">As contagens consideram o filtro atual. <Link className="table-link" href={hrefFor("")}>Ver todos</Link></p>}
    <FilterChips active={type || "todos"} items={[{ key: "todos", label: "Todos", href: hrefFor("") }, ...Object.entries(TYPES).map(([key, label]) => ({ key, label, href: hrefFor(key) }))]} />
    <section className="panel">
      <div className="panel-header"><div><h2>Eventos</h2><p>Últimos {LIMIT} · mais recentes primeiro</p></div><span className="count-pill">{rows.length}</span></div>
      {(security.error || audit.error) && <ErrorNote retry>Não foi possível carregar todos os eventos.</ErrorNote>}
      {rows.length === 0 && !security.error && !audit.error && <p className="empty-state">Nenhum evento neste filtro.</p>}
      {rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[900px]">
        <thead><tr><th>Quando</th><th>Evento</th><th>Quem</th><th>Loja</th><th>Descrição</th><th><span className="screen-reader-only">Abrir</span></th></tr></thead>
        <tbody>{rows.map((row) => <tr key={`${row.event_type}-${row.id}`}>
          <td className="whitespace-nowrap text-muted">{formatDateTime(row.created_at)}<small className="md:!hidden !whitespace-normal"><strong>{TYPES[row.event_type] ?? row.event_type}</strong> · {who(row.actor_id)}</small></td>
          <td><strong className="block">{TYPES[row.event_type] ?? row.event_type}</strong></td>
          <td>{row.actor_id ? <span title={row.actor_id}>{who(row.actor_id)}</span> : <span className="text-muted">{who(null)}</span>}</td>
          <td>{row.store_id ? <Link className="table-link" href={`/operador/lojas/${row.store_id}`}>{storeName.get(row.store_id) ?? "Loja"}</Link> : "—"}</td>
          <td className="max-w-[420px] text-muted">{describe(row, who) || "—"}</td>
          <td className="text-right">{row.application_id && <Link href={`/operador/solicitacoes/${row.application_id}`} className="table-link">Solicitação</Link>}</td>
        </tr>)}</tbody>
      </table></div>}
    </section>
    <p className="page-footnote">Quem: e-mail para operadores; usuários de loja aparecem pelo final do identificador (veja o e-mail em Auditoria, filtrando a loja).</p>
  </div>;
}
