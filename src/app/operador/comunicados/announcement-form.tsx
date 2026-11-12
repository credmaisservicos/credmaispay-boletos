"use client";

import { useActionState } from "react";
import { unstable_rethrow } from "next/navigation";
import { createAnnouncement, type AnnouncementFormState } from "@/app/actions/operator-tools";
import { PendingSubmit } from "@/components/pending-submit";
import { STORE_SEGMENTS } from "@/lib/store/registration";

export function AnnouncementForm({ segments, stores }: { segments: string[]; stores: { id: string; name: string }[] }) {
  const [state, action] = useActionState<AnnouncementFormState, FormData>(async (previous, data) => {
    const values = Object.fromEntries(["title","body","audience","segment","store_id","visible_from","email"].map(name => [name, String(data.get(name) ?? "")]));
    try { return await createAnnouncement(previous, data); }
    catch (error) {
      unstable_rethrow(error);
      return { values, message: "Não foi possível confirmar o envio. Seus campos foram preservados. Confira a lista antes de tentar novamente." };
    }
  }, {});
  return <form action={action} id="ann-form" className="decision-form" key={JSON.stringify(state.values ?? {})}>
    {state.message && <p className="form-error" role="alert">{state.message}</p>}
    <div className="form-field"><label htmlFor="ann-title">Título</label><input id="ann-title" name="title" defaultValue={state.values?.title} required minLength={3} maxLength={120} /></div>
    <div className="form-field"><label htmlFor="ann-body">Mensagem</label><textarea id="ann-body" name="body" defaultValue={state.values?.body} rows={5} required minLength={3} maxLength={4000} /></div>
    <div className="form-grid">
      <div className="form-field"><label htmlFor="ann-audience">Para quem</label><select id="ann-audience" name="audience" defaultValue={state.values?.audience ?? "all"}><option value="all">Todas as lojas</option><option value="segment">Um segmento</option><option value="store">Uma loja</option></select></div>
      <div className="form-field"><label htmlFor="ann-segment">Segmento (se escolhido)</label><select id="ann-segment" name="segment" defaultValue={state.values?.segment ?? ""}><option value="">—</option>{segments.map(segment => <option key={segment} value={segment}>{STORE_SEGMENTS[segment] ?? segment}</option>)}</select></div>
      <div className="form-field"><label htmlFor="ann-store">Loja (se escolhida)</label><select id="ann-store" name="store_id" defaultValue={state.values?.store_id ?? ""}><option value="">—</option>{stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></div>
    </div>
    <div className="form-field"><label htmlFor="ann-when">Publicar em (opcional, para agendar)</label><input id="ann-when" name="visible_from" type="datetime-local" defaultValue={state.values?.visible_from} /></div>
    <label className="cancel-confirm"><input type="checkbox" name="email" value="yes" defaultChecked={state.values?.email === "yes"} /> Enviar também por e-mail aos usuários das lojas (só para envio imediato)</label>
    <PendingSubmit className="button-primary" pendingLabel="Publicando…">Publicar comunicado</PendingSubmit>
    <p className="form-microcopy !m-0">Sem data, as lojas recebem na hora. Com data, recebem no horário marcado.</p>
  </form>;
}
