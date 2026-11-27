import Link from "next/link";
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
  const notices = storeNoticePreferences(membership);
  return <div className="page-content">
    <header className="page-heading">
      <div><h1>Preferências de aviso</h1><p>{storeName} · Sua conta nesta unidade</p></div>
      <Link className="button-secondary" href="/loja/notificacoes">Voltar aos avisos</Link>
    </header>
    {preview && <p className="record-action-feedback">Prévia. As preferências podem ser salvas ao entrar no painel da unidade.</p>}
    {params.erro === "1" && !preview && <p className="record-action-feedback" role="alert">A preferência não foi confirmada. Confira a unidade ativa e tente novamente.</p>}
    {params.salvo === "1" && !preview && <p className="record-action-feedback" role="status">Preferência salva.</p>}
    <section className="panel" aria-labelledby="store-notice-channels">
      <h2 id="store-notice-channels">Canais de entrega</h2>
      <p>Seus avisos continuam no painel. Ative o push em cada aparelho em <Link href="/loja/conta">Minha conta</Link>.</p>
      <p>Os avisos opcionais por WhatsApp ainda não estão disponíveis para a equipe da loja.</p>
      {!preview && !Array.isArray(preferences?.data) ? <ErrorNote retry>Não foi possível carregar suas preferências.</ErrorNote> : notices.length === 0 ? <p>Seu perfil acompanha os avisos pelo painel.</p> : <ul className="action-list">
        {notices.map(notice => <li className="action-item" key={notice.kind}>
          <div className="min-w-0"><strong>{notice.label}</strong></div>
          <div className="flex flex-wrap items-center gap-2">
            {notice.channels.map(channel => {
              const disabled = preferences?.data?.some((item: { kind: string; channel: string }) => item.kind === notice.kind && item.channel === channel) ?? false;
              const label = `${disabled ? "Ativar" : "Pausar"} ${STORE_NOTICE_CHANNEL_LABELS[channel].toLocaleLowerCase("pt-BR")}`;
              return <form action={saveStoreNotificationPreference} key={channel}>
                <input type="hidden" name="unidade" value={storeId} />
                <input type="hidden" name="tipo" value={notice.kind} />
                <input type="hidden" name="canal" value={channel} />
                <input type="hidden" name="ativar" value={disabled ? "sim" : "nao"} />
                <PendingSubmit className="button-secondary min-h-11" disabled={preview} pendingLabel="Salvando…"
                  aria-label={`${label} para ${notice.label.toLocaleLowerCase("pt-BR")}`}>
                  {label}
                </PendingSubmit>
              </form>;
            })}
          </div>
        </li>)}
      </ul>}
    </section>
  </div>;
}
