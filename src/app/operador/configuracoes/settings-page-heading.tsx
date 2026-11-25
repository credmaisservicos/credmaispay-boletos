import { Suspense } from "react";
import { History, Undo2 } from "lucide-react";
import { revertSettingsChange } from "@/app/actions/settings-revert";
import { requireOperatorPermission } from "@/lib/operator/context";
import { latestSectionChange, shortChangeDate, type SettingsChangeEvent } from "@/lib/operator/settings-history";
import { SETTING_LABELS, settingValue } from "@/lib/operator/setting-labels";
import { SETTINGS_SECTIONS, settingsHref, type SettingsSection } from "./sections";
import { ConfirmButton, UndoFlash } from "./settings-actions";

export type SettingsSearchParams = Promise<Record<string, string | undefined>>;

/** Section title plus "última mudança por X em dd/mm" with undo, read from the same history as the Histórico page. */
export async function SettingsPageHeading({ section }: { section: SettingsSection }) {
  const item = SETTINGS_SECTIONS.find((item) => item.slug === section)!;
  const { client } = await requireOperatorPermission("admin");
  let last: ReturnType<typeof latestSectionChange> = null;
  let who = "";
  if (item.keys.length) {
    const [{ data: events }, { data: team }] = await Promise.all([
      client.from("security_events").select("id, actor_id, details, created_at").eq("event_type", "settings.changed").order("created_at", { ascending: false }).limit(60),
      client.rpc("operator_team"),
    ]);
    last = latestSectionChange((events ?? []) as SettingsChangeEvent[], item.keys);
    const email = ((team ?? []) as { user_id: string; email: string }[]).find((row) => row.user_id === last?.actor_id)?.email;
    who = email ?? (last?.actor_id ? `usuário …${last.actor_id.slice(-6)}` : "o sistema");
  }
  const summary = last?.differences.map(([key, value]) => `${SETTING_LABELS[key] ?? key}: ${settingValue(key, value.de)} → ${settingValue(key, value.para)}`).join("\n");
  return <>
    <div className="page-heading settings-page-heading"><div>
      <h1 tabIndex={-1}>{item.label}</h1>
      <p>{item.description}</p>
    </div>
    {last && <div className="settings-last-change">
      <span><History size={14} aria-hidden="true" /> Última mudança por {who} em {shortChangeDate(last.created_at)}</span>
      {last.revertible && <form action={revertSettingsChange}>
        <input type="hidden" name="event" value={last.id} /><input type="hidden" name="from" value={settingsHref(section)} />
        {last.differences.map(([key]) => <input key={key} type="hidden" name="keys" value={key} />)}
        <ConfirmButton className="button-secondary" message={`Voltar para o valor anterior?\n\n${summary}\n\nOs valores atuais (à esquerda) serão trocados pelos anteriores (à direita).`}><Undo2 size={14} aria-hidden="true" /> Desfazer</ConfirmButton>
      </form>}
    </div>}
    </div>
    <Suspense><UndoFlash /></Suspense>
  </>;
}
