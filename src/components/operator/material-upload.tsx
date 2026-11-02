"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, LoaderCircle } from "lucide-react";
import { publishMaterial } from "@/app/actions/materials";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/pdf": "pdf", "video/mp4": "mp4" };
const MAX = 25 * 1024 * 1024;

/** Operator uploads a banner/poster/post/video; the file goes straight to the public materials bucket. */
export function MaterialUpload({ segments, stores }: { segments: [string, string][]; stores: { id: string; name: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("file");
    if (!(file instanceof File) || !file.size) { setMessage("Escolha o arquivo."); return; }
    const ext = TYPES[file.type];
    if (!ext) { setMessage("Use PNG, JPG, WebP, PDF ou MP4."); return; }
    if (file.size > MAX) { setMessage("Arquivo maior que 25 MB."); return; }
    const client = createSupabaseBrowserClient();
    if (!client) { setMessage("Envio indisponível."); return; }
    setBusy(true); setMessage("");
    const path = `materiais/${crypto.randomUUID()}.${ext}`;
    const { error } = await client.storage.from("marketing-materials").upload(path, file, { contentType: file.type, upsert: false, cacheControl: "86400" });
    if (error) { setBusy(false); setMessage("Não foi possível enviar o arquivo."); return; }
    data.delete("file");
    data.set("object_path", path); data.set("mime_type", file.type); data.set("size", String(file.size));
    const result = await publishMaterial(data);
    setBusy(false);
    if (!result.ok) { setMessage(result.message ?? "Não foi possível publicar."); await client.storage.from("marketing-materials").remove([path]); return; }
    form.reset(); setPreview(null);
    router.refresh();
    setMessage("Material publicado. As lojas foram avisadas.");
  }

  return <form onSubmit={submit} className="decision-form material-form">
    <label className="batch-drop">{preview ? <LocalPreview src={preview} /> : <ImagePlus size={20} />}<span>Escolher arquivo (PNG, JPG, WebP, PDF ou MP4 até 25 MB)</span>
      <input type="file" name="file" accept="image/png,image/jpeg,image/webp,application/pdf,video/mp4" required onChange={(event) => { const file = event.target.files?.[0]; setPreview(file && file.type.startsWith("image/") ? URL.createObjectURL(file) : null); }} /></label>
    <div className="form-grid">
      <div className="form-field"><label htmlFor="mat-title">Título</label><input id="mat-title" name="title" required minLength={3} maxLength={120} placeholder="Ex.: Banner Black Friday no carnê" /></div>
      <div className="form-field"><label htmlFor="mat-kind">Tipo</label><select id="mat-kind" name="kind" defaultValue="banner"><option value="banner">Banner</option><option value="cartaz">Cartaz para imprimir</option><option value="post">Post (feed)</option><option value="story">Story / Status</option><option value="video">Vídeo</option><option value="promocao">Promoção</option><option value="outro">Outro</option></select></div>
      <div className="form-field"><label htmlFor="mat-audience">Para quais lojas</label><select id="mat-audience" name="audience" defaultValue="all"><option value="all">Todas</option><option value="segment">Um segmento</option><option value="store">Uma loja</option></select></div>
      <div className="form-field"><label htmlFor="mat-segment">Segmento (se escolhido)</label><select id="mat-segment" name="segment" defaultValue=""><option value="">—</option>{segments.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
      <div className="form-field"><label htmlFor="mat-store">Loja (se escolhida)</label><select id="mat-store" name="store_id" defaultValue=""><option value="">—</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></div>
      <div className="form-field"><label htmlFor="mat-start">Disponível a partir de (opcional)</label><input id="mat-start" name="starts_on" type="date" /></div>
      <div className="form-field"><label htmlFor="mat-end">Válido até (opcional)</label><input id="mat-end" name="ends_on" type="date" /></div>
    </div>
    <div className="form-field"><label htmlFor="mat-description">Orientação para a loja (opcional)</label><textarea id="mat-description" name="description" rows={2} maxLength={1000} placeholder="Ex.: imprima em A3 e cole na vitrine. Promoção válida até o fim do mês." /></div>
    <div className="form-field"><label htmlFor="mat-caption">Legenda pronta para redes sociais (opcional)</label><textarea id="mat-caption" name="caption" rows={3} maxLength={2000} placeholder="Ex.: Compre agora e pague no carnê! Faça sua ficha pelo celular." /></div>
    {message && <p className={message.startsWith("Material publicado") ? "info-banner" : "form-error"} role="status">{message}</p>}
    <button className="button-primary" type="submit" disabled={busy}>{busy ? <LoaderCircle size={14} className="spin" /> : null} Publicar para as lojas</button>
  </form>;
}

/** Preview of the chosen local file (object URL, not optimizable by next/image). */
function LocalPreview({ src }: { src: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- local object URL preview.
  return <img src={src} alt="" className="material-preview-small" />;
}
