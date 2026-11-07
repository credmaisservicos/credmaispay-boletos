import { History } from "lucide-react";
import { formatDateTime } from "@/lib/ui/labels";
import { SETTING_LABELS, settingValue, settingsDifferences } from "@/lib/operator/setting-labels";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading } from "../settings-page-heading";
import { ErrorNote } from "@/components/ui";

export default async function SettingsPage() {
  const { client } = await requireOperatorPermission("admin");
  const [{ data: changes, error: changesError }, { data: team, error: teamError }] = await Promise.all([
    client.from("security_events").select("id, actor_id, details, created_at").eq("event_type", "settings.changed").order("created_at", { ascending: false }).limit(150),
    client.rpc("operator_team"),
  ]);
  const emailById = new Map(((team ?? []) as { user_id: string; email: string }[]).map((row) => [row.user_id, row.email]));
  const history = (changes ?? []).map((change) => ({ ...change, differences: settingsDifferences(change.details) })).filter((change) => change.differences.length > 0).slice(0, 30);
  return <>
    <SettingsPageHeading section="historico" />

    <div className="settings-section-body">
<section className="detail-card is-wide" id="historico">
      <div className="form-panel-heading"><span className="form-step"><History size={15} /></span><div><h2>Histórico de mudanças</h2><p>Mudanças recentes nas configurações da plataforma, com o valor anterior, o novo e o responsável.</p></div></div>
      {teamError && <ErrorNote retry>Os nomes dos responsáveis não puderam ser carregados. O histórico mostra o identificador do usuário quando disponível.</ErrorNote>}
      {changesError ? <ErrorNote retry>Não foi possível carregar as mudanças de configuração.</ErrorNote> : history.length === 0 ? <p className="status-explainer">Nenhuma alteração de configuração encontrada no histórico recente.</p>
        : <ol className="timeline">{history.map((change) => <li key={change.id}>
          <strong>{change.actor_id ? emailById.get(change.actor_id) ?? `Usuário …${String(change.actor_id).slice(-6)}` : "Sistema"}</strong>
          {change.differences.map(([key, value]) => <span key={key}>{SETTING_LABELS[key] ?? key}: {settingValue(key, value.de)} → {settingValue(key, value.para)}</span>)}
          <small>{formatDateTime(change.created_at)}</small>
        </li>)}</ol>}
    </section>
    </div>
  </>;
}
