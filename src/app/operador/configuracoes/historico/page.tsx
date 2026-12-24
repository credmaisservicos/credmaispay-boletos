import { z } from "zod";
import { Undo2 } from "lucide-react";
import { revertSettingsChange } from "@/app/actions/settings-revert";
import { REVERTIBLE_SETTINGS } from "@/lib/operator/settings-history";
import { AUDIT_EVENT_LABELS, formatDateTime } from "@/lib/ui/labels";
import { SETTING_LABELS, settingValue, settingsDifferences } from "@/lib/operator/setting-labels";
import { requireOperatorPermission } from "@/lib/operator/context";
import { queryText } from "@/lib/ui/search-params.mjs";
import { positivePage } from "@/components/list-pagination";
import { AdminAlert, AdminBadge, AdminHeading, AdminPagination, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { AdminConfirmFormButton } from "@/components/operator/admin-settings-history-controls";

const settingsHistory = z.object({ count: z.number().int().nonnegative(), items: z.array(z.object({ id: z.string(), actor_id: z.string().nullable(), event_type: z.string(), created_at: z.string(), unit_name: z.string().nullable(), details: z.record(z.string(), z.unknown()) })) });
const operatorTeam = z.array(z.object({ user_id: z.string(), email: z.string() }));
const unitFields = {
  "store.fees_changed": [["commission_rate_bps", "commission_from", "commission_to"], ["monthly_fee_cents", "monthly_fee_from", "monthly_fee_to"], ["setup_fee_cents", "setup_fee_from", "setup_fee_to"]],
  "store.credit_portfolio_changed": [["credit_portfolio_limit_cents", "previous_cents", "limit_cents"]],
} as const;
const labels = { ...SETTING_LABELS, credit_portfolio_limit_cents: "Teto da carteira" } as Record<string, string>;

function differences(type: string, details: Record<string, unknown>) {
  if (!Object.hasOwn(unitFields, type)) return settingsDifferences(details);
  return unitFields[type as keyof typeof unitFields].flatMap(([key, before, after]) => Object.hasOwn(details, before) && Object.hasOwn(details, after) && details[before] !== details[after] ? [[key, { de: details[before], para: details[after] }] as const] : []);
}

export default async function SettingsHistoryPage({ searchParams }: { searchParams: Promise<{ origem?: string; pessoa?: string; pagina?: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const scope = params.origem === "platform" || params.origem === "store" ? params.origem : "";
  const person = z.uuid().safeParse(queryText(params.pessoa, 36)).data;
  const page = positivePage(params.pagina);
  const [{ data: changes, error: changesError }, { data: team, error: teamError }] = await Promise.all([
    client.rpc("operator_settings_history", { p_scope: scope, p_actor: person, p_page: page }),
    client.rpc("operator_team"),
  ]);
  const emailById = new Map((operatorTeam.safeParse(team).data ?? []).map((row) => [row.user_id, row.email]));
  const result = settingsHistory.safeParse(changes).data;
  const history = (result?.items ?? []).map((change) => ({ ...change, differences: differences(change.event_type, change.details) }));
  const actor = (id: string | null) => id ? emailById.get(id) ?? `Usuário …${id.slice(-6)}` : "Sistema";
  return <AdminScreen>
    <AdminHeading eyebrow="Configurações" title="Histórico de alterações" description="Quem alterou as configurações, quando e quais valores mudaram." />
    {teamError && <AdminAlert tone="warning">Não foi possível carregar os nomes da equipe; alguns responsáveis aparecem pelo identificador.</AdminAlert>}
    {changesError || !result ? <AdminAlert tone="danger">Não foi possível carregar as alterações.</AdminAlert> : <AdminPanel title={`${result.count} alterações`} description="O histórico inclui a plataforma e as unidades.">
      <form method="get" action="/operador/configuracoes/historico" className="a2-history-filters">
        <label className="a2-field">Origem<select name="origem" defaultValue={scope}><option value="">Plataforma e unidades</option><option value="platform">Plataforma</option><option value="store">Unidades</option></select></label>
        <label className="a2-field">Responsável<select name="pessoa" defaultValue={person ?? ""}><option value="">Todos</option>{person && !emailById.has(person) && <option value={person}>{actor(person)}</option>}{[...emailById].map(([id, email]) => <option key={id} value={id}>{email}</option>)}</select></label>
        <button className="a2-button is-secondary" type="submit">Filtrar</button>
      </form>
      {history.length === 0 ? <p className="a2-empty">Nenhuma alteração encontrada.</p> : <AdminTable label="Histórico de alterações"><thead><tr><th>Data</th><th>Responsável</th><th>Alteração</th><th>Valores</th><th>Ação</th></tr></thead><tbody>{history.map((change) => <tr key={change.id}>
        <td>{formatDateTime(change.created_at)}</td><td>{actor(change.actor_id)}{change.unit_name && <small>{change.unit_name}</small>}</td>
        <td><AdminBadge>{AUDIT_EVENT_LABELS[change.event_type] ?? (change.event_type === "settings.changed" ? "Configuração alterada" : change.event_type)}</AdminBadge>{change.event_type === "contract.template_saved" && typeof change.details.version === "number" && <small>Versão {change.details.version}</small>}</td>
        <td>{change.differences.length ? <ul className="a2-history-values">{change.differences.map(([key, value]) => <li key={key}><strong>{labels[key] ?? key}</strong><span>{settingValue(key, value.de)} → {settingValue(key, value.para)}</span></li>)}</ul> : <span>Sem valores comparáveis</span>}</td>
        <td>{change.event_type === "settings.changed" && change.differences.length > 0 && change.differences.every(([key]) => REVERTIBLE_SETTINGS.has(key)) ? <form action={revertSettingsChange}><input type="hidden" name="event" value={change.id} />{change.differences.map(([key]) => <input key={key} type="hidden" name="keys" value={key} />)}<AdminConfirmFormButton confirmation={`Restaurar os valores anteriores?\n\n${change.differences.map(([key, value]) => `${labels[key] ?? key}: ${settingValue(key, value.para)} → ${settingValue(key, value.de)}`).join("\n")}`}><Undo2 size={14} aria-hidden="true" /> Desfazer</AdminConfirmFormButton></form> : "—"}</td>
      </tr>)}</tbody></AdminTable>}
      {result && <AdminPagination page={page} count={result.count} pageSize={30} label="Paginação do histórico" href={(next) => { const query = new URLSearchParams({ pagina: String(next) }); if (scope) query.set("origem", scope); if (person) query.set("pessoa", person); return `/operador/configuracoes/historico?${query}`; }} />}
    </AdminPanel>}
  </AdminScreen>;
}
