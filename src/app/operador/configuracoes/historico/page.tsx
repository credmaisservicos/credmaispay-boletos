import { History } from "lucide-react";
import { formatDateTime } from "@/lib/ui/labels";
import { SETTING_LABELS, settingValue } from "@/lib/operator/setting-labels";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading } from "../settings-page-heading";

export default async function SettingsPage() {
  const { client } = await requireOperatorPermission("admin");
  const [{ data: changes }, { data: team }] = await Promise.all([
    client.from("security_events").select("id, actor_id, details, created_at").eq("event_type", "settings.changed").order("created_at", { ascending: false }).limit(30),
    client.rpc("operator_team"),
  ]);
  const emailById = new Map(((team ?? []) as { user_id: string; email: string }[]).map((row) => [row.user_id, row.email]));
  return <>
    <SettingsPageHeading section="historico" />

    <div className="settings-section-body">
<section className="detail-card is-wide" id="historico">
      <div className="form-panel-heading"><span className="form-step"><History size={15} /></span><div><h2>Histórico de mudanças</h2><p>Últimas 30 alterações nas configurações da plataforma, com o valor anterior e o novo.</p></div></div>
      {(changes ?? []).length === 0 ? <p className="status-explainer">Nenhuma alteração registrada ainda.</p>
        : <ol className="timeline">{(changes ?? []).map((change) => <li key={change.id}>
          <strong>{change.actor_id ? emailById.get(change.actor_id) ?? `Usuário …${String(change.actor_id).slice(-6)}` : "Sistema"}</strong>
          {Object.entries((change.details ?? {}) as Record<string, { de?: unknown; para?: unknown }>).map(([key, value]) => <span key={key}>{SETTING_LABELS[key] ?? key}: {settingValue(key, value?.de)} → {settingValue(key, value?.para)}</span>)}
          <small>{formatDateTime(change.created_at)}</small>
        </li>)}</ol>}
    </section>
    </div>
  </>;
}
