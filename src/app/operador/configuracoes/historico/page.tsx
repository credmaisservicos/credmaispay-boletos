import { History, Undo2 } from "lucide-react";
import { revertSettingsChange } from "@/app/actions/settings-revert";
import { REVERTIBLE_SETTINGS } from "@/lib/operator/settings-history";
import { ConfirmButton } from "../settings-actions";
import { formatDateTime } from "@/lib/ui/labels";
import { SETTING_LABELS, settingValue, settingsDifferences } from "@/lib/operator/setting-labels";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading } from "../settings-page-heading";
import { ErrorNote } from "@/components/ui";
import { RankBars } from "@/components/charts";

export default async function SettingsPage() {
  const { client } = await requireOperatorPermission("admin");
  const [{ data: changes, error: changesError }, { data: team, error: teamError }] = await Promise.all([
    client.from("security_events").select("id, actor_id, details, created_at").eq("event_type", "settings.changed").order("created_at", { ascending: false }).limit(150),
    client.rpc("operator_team"),
  ]);
  const emailById = new Map(((team ?? []) as { user_id: string; email: string }[]).map((row) => [row.user_id, row.email]));
  const history = (changes ?? []).map((change) => ({ ...change, differences: settingsDifferences(change.details) })).filter((change) => change.differences.length > 0).slice(0, 30);
  const tally = (keys: string[]) => [...keys.reduce((map, key) => map.set(key, (map.get(key) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const actor = (id: string | null) => id ? emailById.get(id) ?? `Usuário …${String(id).slice(-6)}` : "Sistema";
  return <>
    <SettingsPageHeading section="historico" />

    <div className="settings-section-body">
    <div className="settings-visual-grid">
      <section className="detail-card"><RankBars title="Mais alteradas" empty="Nenhuma alteração recente." rows={tally(history.flatMap((change) => change.differences.map(([key]) => key))).map(([key, count]) => ({ key, label: SETTING_LABELS[key] ?? key, value: count, display: `${count}x` }))} /></section>
      <section className="detail-card"><RankBars title="Quem alterou" hatch empty="Nenhuma alteração recente." rows={tally(history.map((change) => actor(change.actor_id))).map(([name, count]) => ({ key: name, label: name, value: count, display: `${count} ${count === 1 ? "mudança" : "mudanças"}` }))} /></section>
    </div>
<section className="detail-card is-wide" id="historico">
      <div className="form-panel-heading"><span className="form-step"><History size={15} /></span><div><h2>Histórico de mudanças</h2><p>Mudanças recentes nas configurações da plataforma, com o valor anterior, o novo e o responsável.</p></div></div>
      {teamError && <ErrorNote retry>Os nomes dos responsáveis não puderam ser carregados. O histórico mostra o identificador do usuário quando disponível.</ErrorNote>}
      {changesError ? <ErrorNote retry>Não foi possível carregar as mudanças de configuração.</ErrorNote> : history.length === 0 ? <p className="status-explainer">Nenhuma alteração de configuração encontrada no histórico recente.</p>
        : <ol className="timeline">{history.map((change) => <li key={change.id}>
          <strong>{actor(change.actor_id)}</strong>
          {change.differences.map(([key, value]) => <span key={key}>{SETTING_LABELS[key] ?? key}: {settingValue(key, value.de)} → {settingValue(key, value.para)}</span>)}
          <small>{formatDateTime(change.created_at)}</small>
          {change.differences.every(([key]) => REVERTIBLE_SETTINGS.has(key)) && <form action={revertSettingsChange} className="settings-undo-form">
            <input type="hidden" name="event" value={change.id} />
            {change.differences.map(([key]) => <input key={key} type="hidden" name="keys" value={key} />)}
            <ConfirmButton className="button-secondary" message={`Voltar para o valor anterior?\n\n${change.differences.map(([key, value]) => `${SETTING_LABELS[key] ?? key}: ${settingValue(key, value.para)} → ${settingValue(key, value.de)}`).join("\n")}\n\nSe a configuração mudou de novo depois desse registro, o desfazer é recusado.`}><Undo2 size={14} aria-hidden="true" /> Desfazer</ConfirmButton>
          </form>}
        </li>)}</ol>}
    </section>
    </div>
  </>;
}
