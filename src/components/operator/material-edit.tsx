"use client";

import { useState, type FormEvent } from "react";
import { ModalAction } from "@/components/modal-action";
import { useRouter } from "next/navigation";
import { editMaterial, reserveMaterialReplacement } from "@/app/actions/admin-management";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { Material } from "@/components/material-card";

const KINDS: Record<string, string> = { banner: "Banner", cartaz: "Cartaz", post: "Post", story: "Story / Status", video: "Vídeo", promocao: "Promoção", outro: "Outro" };
const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/pdf": "pdf", "video/mp4": "mp4" };

export function MaterialEdit({ material, stores, segments }: { material: Material & { store_id: string | null }; stores: { id: string; name: string }[]; segments: [string, string][] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget), file = data.get("file");
    setBusy(true); setMessage("");
    try {
      if (file instanceof File && file.size > 0) {
        const ext = TYPES[file.type], client = createSupabaseBrowserClient();
        if (!ext || file.size > 26214400) { setMessage("Use PNG, JPG, WebP, PDF ou MP4 até 25 MB."); return; }
        if (!client) { setMessage("Envio indisponível."); return; }
        const path = `materiais/${crypto.randomUUID()}.${ext}`;
        const reservation = new FormData(); reservation.set("id", material.id); reservation.set("object_path", path);
        if (!(await reserveMaterialReplacement(reservation))) { setMessage("Não foi possível reservar a substituição. Atualize a página."); return; }
        const { error } = await client.storage.from("marketing-materials").upload(path, file, { contentType: file.type, upsert: false, cacheControl: "0" });
        if (error) { setMessage("Não foi possível enviar o arquivo."); return; }
        data.set("object_path", path); data.set("mime_type", file.type); data.set("size", String(file.size));
      }
      data.delete("file");
      const result = await editMaterial(data);
      setMessage(result.message);
      // Do not delete an uploaded file after an ambiguous response: the database may already reference it.
      if (result.ok) router.refresh();
    } catch { setMessage("Não foi possível confirmar. Atualize a página antes de tentar novamente; o envio pode ter sido salvo."); }
    finally { setBusy(false); }
  }
  return <ModalAction label="Editar material / substituir arquivo" title="Editar material" wide>
    <form onSubmit={submit} className="boleto-form">
      <input type="hidden" name="id" value={material.id} />
      <label>Título<input name="title" defaultValue={material.title} required minLength={3} maxLength={120} /></label>
      <label>Tipo<select name="kind" defaultValue={material.kind}>{Object.entries(KINDS).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
      <label>Orientação<textarea name="description" defaultValue={material.description ?? ""} maxLength={1000} rows={3} /></label>
      <label>Legenda<textarea name="caption" defaultValue={material.caption ?? ""} maxLength={2000} rows={3} /></label>
      <label>Início<input name="starts_on" type="date" defaultValue={material.starts_on ?? ""} /></label>
      <label>Fim<input name="ends_on" type="date" defaultValue={material.ends_on ?? ""} /></label>
      <label>Público<select name="audience" defaultValue={material.audience ?? "all"}><option value="all">Todas as lojas</option><option value="segment">Um segmento</option><option value="store">Uma loja</option></select></label>
      <label>Segmento<select name="segment" defaultValue={material.segment ?? ""}><option value="">—</option>{segments.map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
      <label>Loja<select name="store_id" defaultValue={material.store_id ?? ""}><option value="">—</option>{stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
      <label>Substituir arquivo (opcional, até 25 MB)<input name="file" type="file" accept="image/png,image/jpeg,image/webp,application/pdf,video/mp4" /></label>
      <p className="form-microcopy">Após salvar, o arquivo anterior é removido do Storage. Cópias já baixadas ou em cache podem continuar disponíveis.</p>
      {message && <p role="status" className="status-explainer">{message}</p>}
      <button className="button-primary" type="submit" disabled={busy}>{busy ? "Salvando…" : "Salvar alterações"}</button>
    </form>
  </ModalAction>;
}
