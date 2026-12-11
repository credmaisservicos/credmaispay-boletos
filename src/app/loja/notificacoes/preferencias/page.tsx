import { PushToggle } from "@/components/push-toggle";
import { vapidPublicKey } from "@/lib/push/send";
import { SettingsHeading } from "@/components/chronicle/page-header";
import { ErrorNote } from "@/components/ui";
import { PendingSubmit } from "@/components/pending-submit";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStore } from "@/lib/store/context";
import { STORE_NOTICE_CHANNEL_LABELS, storeNoticePreferences } from "@/lib/store/notification-preferences";
import { saveStoreNotificationPreference } from "./actions";

export default async function StoreNotificationPreferencesPage({ searchParams }: { searchParams: Promise<{ salvo?: string; erro?: string }> }) {
  const { client, membership, storeId, storeName } = await requireStore(true);
  const [params, preview] = await Promise.all([searchParams, isPreviewMode()]);
  const preferences = preview ? null : await client.rpc("store_notification_preferences");
  const pushKey = preview ? null : vapidPublicKey();
  const notices = storeNoticePreferences(membership);
  return <div className="settings-stack">
    <SettingsHeading title="Preferências de aviso" description={`${storeName} · Sua conta nesta unidade`} />
    {preview && <p className="record-action-feedback">Prévia. As preferências podem ser salvas ao entrar no painel da unidade.</p>}
    {params.erro === "1" && !preview && <p className="record-action-feedback" role="alert">A preferência não foi confirmada. Confira a unidade ativa e tente novamente.</p>}
    {params.salvo === "1" && !preview && <p className="record-action-feedback" role="status">Preferência salva.</p>}
    <section className="settings-card" aria-labelledby="store-notice-channels">
      <h2 id="store-notice-channels">Canais de entrega</h2>
      <p>Seus avisos continuam no painel. Escolha quais eventos também chegam por outros canais.</p>
      <p>Os avisos opcionais por WhatsApp ainda não estão disponíveis para a equipe da loja.</p>
      {!preview && !Array.isArray(preferences?.data) ? <ErrorNote retry>Não foi possível carregar suas preferências.</ErrorNote> : notices.length === 0 ? <p>Seu perfil acompanha os avisos pelo painel.</p> : <ul className="action-list settings-notices">
        {notices.map(notice => <li className="action-item" key={notice.kind}>
          <div className="min-w-0"><strong>{notice.label}</strong></div>
          <div className="settings-notice-actions">
            {notice.channels.map(channel => {
              const disabled = preferences?.data?.some((item: { kind: string; channel: string }) => item.kind === notice.kind && item.channel === channel) ?? false;
              const label = `${disabled ? "Ativar" : "Pausar"} ${STORE_NOTICE_CHANNEL_LABELS[channel].toLocaleLowerCase("pt-BR")}`;
              return <form action={saveStoreNotificationPreference} key={channel}>
                <input type="hidden" name="unidade" value={storeId} />
                <input type="hidden" name="tipo" value={notice.kind} />
                <input type="hidden" name="canal" value={channel} />
                <input type="hidden" name="ativar" value={disabled ? "sim" : "nao"} />
                <PendingSubmit className="chronicle-button settings-notice-channel" data-enabled={!disabled} disabled={preview} pendingLabel="Salvando…"
                  aria-label={`${label} para ${notice.label.toLocaleLowerCase("pt-BR")}`}>
                  <span className="settings-toggle" aria-hidden />{label}
                </PendingSubmit>
              </form>;
            })}
          </div>
        </li>)}
      </ul>}
    </section>
    <section className="settings-card" id="avisos-no-aparelho">
      <h2>Push neste aparelho</h2>
      {pushKey ? <PushToggle area="store" publicKey={pushKey} /> : <p>{preview ? "Entre na unidade para configurar este aparelho." : "O push está indisponível neste ambiente."}</p>}
    </section>
  </div>;
}
