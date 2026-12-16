import { editStoreAnnouncement, duplicateAnnouncement } from "@/app/actions/admin-management";
import { cancelStoreAnnouncement } from "@/app/actions/operator-edits";
import { AdminConfirmAction } from "@/components/operator/admin-confirm-action";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { STORE_SEGMENTS } from "@/lib/store/registration";

type Announcement = { id: string; title: string; body: string; audience: "all" | "segment" | "store"; segment: string | null; store_id: string | null; visible_from: string; notified_at: string | null };
type Store = { id: string; name: string; segment: string | null };
const brDateTime = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(iso)).replace(" ", "T");

export function OperatorAnnouncementHistoryActions({ item, page, now, stores, segments }: { item: Announcement; page: number; now: string; stores: Store[]; segments: string[] }) {
  const mayEditAudience = !item.notified_at && item.visible_from > now;
  return <div className="a2-announcement-actions">
    <details><summary>Editar</summary><form action={editStoreAnnouncement}>
      <input type="hidden" name="id" value={item.id} /><input type="hidden" name="pagina" value={page} />
      <label>Título<input name="title" defaultValue={item.title} required minLength={3} maxLength={120} /></label>
      <label>Mensagem<textarea name="body" defaultValue={item.body} rows={4} required minLength={3} maxLength={4000} /></label>
      {!item.notified_at && <input type="hidden" name="original_from" value={brDateTime(item.visible_from)} />}
      {!item.notified_at && <label>Publicar em<input name="visible_from" type="datetime-local" defaultValue={brDateTime(item.visible_from)} /></label>}
      {mayEditAudience && <>
        <label>Público<select name="audience" defaultValue={item.audience}><option value="all">Todas as lojas</option><option value="segment">Um segmento</option><option value="store">Uma loja</option></select></label>
        <label>Segmento<select name="segment" defaultValue={item.segment ?? ""}><option value="">Escolha</option>{segments.map((key) => <option key={key} value={key}>{STORE_SEGMENTS[key] ?? key}</option>)}</select></label>
        <label>Loja<select name="store_id" defaultValue={item.store_id ?? ""}><option value="">Escolha</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
      </>}
      <p>{item.notified_at ? "Já publicado: o texto atualizado aparece sem enviar outra notificação." : "Ainda agendado: o comunicado será enviado na data marcada."}</p>
      <AdminSubmit>Salvar alterações</AdminSubmit>
    </form></details>
    <AdminConfirmAction action={cancelStoreAnnouncement} hidden={{ id: item.id, pagina: String(page) }} label="Cancelar comunicado"
      warning="O comunicado sai do painel das lojas e, se ainda estiver agendado, não será enviado. Ele permanece no histórico."
      confirmationName="confirm" confirmationValue="yes" confirmLabel="Confirmo o cancelamento">
      <label>Motivo (obrigatório)<input name="reason" required minLength={3} maxLength={300} /></label>
    </AdminConfirmAction>
    <details><summary>Duplicar</summary><form action={duplicateAnnouncement}>
      <input type="hidden" name="id" value={item.id} /><input type="hidden" name="pagina" value={page} />
      <label>Publicar em (data futura)<input name="visible_from" type="datetime-local" required /></label>
      <p>Cria um novo comunicado agendado com o mesmo texto e público. Leituras e notificações anteriores não são copiadas.</p>
      <AdminSubmit>Criar nova publicação</AdminSubmit>
    </form></details>
  </div>;
}
