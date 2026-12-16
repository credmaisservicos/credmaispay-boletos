import { Suspense } from "react";
import { History, Undo2 } from "lucide-react";
import { revertSettingsChange } from "@/app/actions/settings-revert";
import { requireOperatorPermission } from "@/lib/operator/context";
import { latestSectionChange, shortChangeDate, type SettingsChangeEvent } from "@/lib/operator/settings-history";
import { SETTING_LABELS, settingValue } from "@/lib/operator/setting-labels";
import { SETTINGS_SECTIONS, settingsHref, type SettingsSection } from "@/app/operador/configuracoes/sections";
import { AdminConfirmFormButton, AdminUndoFlash } from "@/components/operator/admin-settings-history-controls";

export async function AdminSettingsHeading({ section }: { section: SettingsSection }) {
  const item = SETTINGS_SECTIONS.find((entry) => entry.slug === section)!;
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
    <header className="a2-heading">
      <div className="a2-heading-copy"><p className="a2-eyebrow">Configurações</p><h1 tabIndex={-1}>{item.label}</h1><p className="a2-description">{item.description}</p></div>
      {last && <div className="a2-settings-change"><span><History size={14} aria-hidden="true" /> Alterada por {who} · {shortChangeDate(last.created_at)}</span>
        {last.revertible && <form action={revertSettingsChange}>
          <input type="hidden" name="event" value={last.id} /><input type="hidden" name="from" value={settingsHref(section)} />
          {last.differences.map(([key]) => <input key={key} type="hidden" name="keys" value={key} />)}
          <AdminConfirmFormButton confirmation={`Voltar aos valores anteriores?\n\n${summary}`}> <Undo2 size={14} aria-hidden="true" /> Desfazer</AdminConfirmFormButton>
        </form>}
      </div>}
    </header>
    <Suspense><AdminUndoFlash /></Suspense>
  </>;
}
