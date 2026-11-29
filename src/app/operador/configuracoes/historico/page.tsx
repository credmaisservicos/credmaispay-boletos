import { History, Undo2 } from "lucide-react";
import { z } from "zod";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { revertSettingsChange } from "@/app/actions/settings-revert";
import { REVERTIBLE_SETTINGS } from "@/lib/operator/settings-history";
import { ConfirmButton } from "../settings-actions";
import { AUDIT_EVENT_LABELS, formatDateTime } from "@/lib/ui/labels";
import { SETTING_LABELS, settingValue, settingsDifferences } from "@/lib/operator/setting-labels";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading } from "../settings-page-heading";
import { ErrorNote } from "@/components/ui";
import { RankBars } from "@/components/charts";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { queryText } from "@/lib/ui/search-params.mjs";

const settingsHistory = z.object({ count: z.number().int().nonnegative(), items: z.array(z.object({
  id: z.string(), actor_id: z.string().nullable(), event_type: z.string(), created_at: z.string(),
  unit_name: z.string().nullable(), details: z.record(z.string(), z.unknown()),
})) });
const operatorTeam = z.array(z.object({ user_id: z.string(), email: z.string() }));
const unitFields = {
  "store.fees_changed": [
    ["commission_rate_bps", "commission_from", "commission_to"],
    ["monthly_fee_cents", "monthly_fee_from", "monthly_fee_to"],
    ["setup_fee_cents", "setup_fee_from", "setup_fee_to"],
  ],
  "store.credit_portfolio_changed": [["credit_portfolio_limit_cents", "previous_cents", "limit_cents"]],
} as const;
const labels = { ...SETTING_LABELS, credit_portfolio_limit_cents: "Teto da carteira" } as Record<string, string>;

function historyDifferences(type: string, details: Record<string, unknown>): ReturnType<typeof settingsDifferences> {
  if (!Object.hasOwn(unitFields, type)) return settingsDifferences(details);
  return unitFields[type as keyof typeof unitFields].flatMap(([key, from, to]) =>
    Object.hasOwn(details, from) && Object.hasOwn(details, to) && details[from] !== details[to]
      ? [[key, { de: details[from], para: details[to] }]] : []);
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ origem?: string; pessoa?: string; pagina?: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const scope = params.origem === "platform" || params.origem === "store" ? params.origem : "";
  const person = z.uuid().safeParse(queryText(params.pessoa, 36)).data;
  const page = positivePage(params.pagina);
  const [{ data: changes, error: changesError }, { data: team, error: teamError }] = await Promise.all([
    client.rpc("operator_settings_history", { p_scope: scope, p_actor: person, p_page: page }),
    client.rpc("operator_team"),
  ]);
  const emailById = new Map((operatorTeam.safeParse(team).data ?? []).map(row => [row.user_id, row.email]));
  const result = settingsHistory.safeParse(changes).data;
  const history = (result?.items ?? []).map((change) => ({ ...change, differences: historyDifferences(change.event_type, change.details) }));
  const tally = (keys: string[]) => [...keys.reduce((map, key) => map.set(key, (map.get(key) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const actor = (id: string | null) => id ? emailById.get(id) ?? `Usuário …${String(id).slice(-6)}` : "Sistema";
  return <>
    <SettingsPageHeading section="historico" />

    <div className="settings-section-body">
    {result && history.length > 0 && <div className="settings-visual-grid">
      <section className="detail-card"><RankBars title="Configurações alteradas nesta página" empty="Sem valores comparáveis nesta página." rows={tally(history.flatMap((change) => change.differences.map(([key]) => key))).map(([key, count]) => ({ key, label: labels[key] ?? key, value: count, display: `${count}x` }))} /></section>
      <section className="detail-card"><RankBars title="Responsáveis nesta página" hatch empty="Nenhuma alteração recente." rows={tally(history.map((change) => actor(change.actor_id))).map(([name, count]) => ({ key: name, label: name, value: count, display: `${count} ${count === 1 ? "mudança" : "mudanças"}` }))} /></section>
    </div>}
    <section className="detail-card is-wide" id="historico">
      <div className="form-panel-heading"><span className="form-step"><History size={15} /></span><div><h2>Histórico de mudanças</h2><p>Mudanças recentes nas configurações da plataforma, com o valor anterior, o novo e o responsável.</p></div></div>
      <ListToolbar action="/operador/configuracoes/historico" label="Filtrar mudanças de configuração"
        filterCount={[scope, person].filter(Boolean).length}
        filters={<>
          <label>Origem<select name="origem" defaultValue={scope}><option value="">Plataforma e unidades</option><option value="platform">Plataforma</option><option value="store">Unidades</option></select></label>
          <label>Responsável<select name="pessoa" defaultValue={person ?? ""}><option value="">Todos</option>{person && !emailById.has(person) && <option value={person}>{actor(person)}</option>}{[...emailById].map(([id, email]) => <option key={id} value={id}>{email}</option>)}</select></label>
        </>}
        clearHref={scope || person ? "/operador/configuracoes/historico" : undefined} />
      {teamError && <ErrorNote retry>Os nomes dos responsáveis não puderam ser carregados. O histórico mostra o identificador do usuário quando disponível.</ErrorNote>}
      {changesError || !result ? <ErrorNote retry>Não foi possível carregar as mudanças de configuração.</ErrorNote> : history.length === 0 ? <p className="status-explainer">Nenhuma alteração de configuração encontrada nesta página.</p>
        : <ol className="timeline">{history.map((change) => <li key={change.id}>
          <strong>{actor(change.actor_id)}</strong>
          {change.event_type !== "settings.changed" && <span>{AUDIT_EVENT_LABELS[change.event_type] ?? "Configuração alterada"}{change.unit_name && ` · ${change.unit_name}`}</span>}
          {change.event_type === "contract.template_saved" && typeof change.details.version === "number" && <span>Versão {change.details.version}</span>}
          {change.differences.map(([key, value]) => <span key={key}>{labels[key] ?? key}: {settingValue(key, value.de)} → {settingValue(key, value.para)}</span>)}
          <small>{formatDateTime(change.created_at)}</small>
          {change.event_type === "settings.changed" && change.differences.length > 0 && change.differences.every(([key]) => REVERTIBLE_SETTINGS.has(key)) && <form action={revertSettingsChange} className="settings-undo-form">
            <input type="hidden" name="event" value={change.id} />
            {change.differences.map(([key]) => <input key={key} type="hidden" name="keys" value={key} />)}
            <ConfirmButton className="button-secondary" message={`Voltar para o valor anterior?\n\n${change.differences.map(([key, value]) => `${SETTING_LABELS[key] ?? key}: ${settingValue(key, value.para)} → ${settingValue(key, value.de)}`).join("\n")}\n\nSe a configuração mudou de novo depois desse registro, o desfazer é recusado.`}><Undo2 size={14} aria-hidden="true" /> Desfazer</ConfirmButton>
          </form>}
        </li>)}</ol>}
      {result && <ListPagination page={page} count={result.count} pageSize={30} href={next => {
        const query = new URLSearchParams({ pagina: String(next) });
        if (scope) query.set("origem", scope);
        if (person) query.set("pessoa", person);
        return `/operador/configuracoes/historico?${query}`;
      }} />}
    </section>
    </div>
  </>;
}
