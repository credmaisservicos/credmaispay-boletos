"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, LoaderCircle } from "lucide-react";
import { publishMaterial, publishOpticalMaterialBatch } from "@/app/actions/materials";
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

const BATCH_MAX_FILES = 100;
const BATCH_MAX_BYTES = 512 * 1024 * 1024;
const formatBytes = (bytes: number) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(bytes / 1024 / 1024) + " MB";

function opticalTitle(filename: string) {
  const name = filename.replace(/^\d{3}-/, "").replace(/\.[^.]+$/, "").replace(/^Ótica-/u, "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return `Ótica · ${name}`.slice(0, 120);
}

/** Uploads a deduplicated set of optical campaign images and publishes them with one store notification. */
export function OpticalMaterialBatchUpload() {
  const router = useRouter();
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const selected = new FormData(form).getAll("files").filter((value): value is File => value instanceof File && value.size > 0);
    const totalBytes = selected.reduce((sum, file) => sum + file.size, 0);
    if (!selected.length) { setMessage("Escolha as artes para publicar."); return; }
    if (selected.length > BATCH_MAX_FILES) { setMessage(`Selecione no máximo ${BATCH_MAX_FILES} arquivos.`); return; }
    if (selected.some((file) => !TYPES[file.type] || !file.type.startsWith("image/"))) { setMessage("Use somente PNG, JPG ou WebP."); return; }
    if (selected.some((file) => file.size > MAX)) { setMessage("Cada imagem pode ter até 25 MB."); return; }
    if (totalBytes > BATCH_MAX_BYTES) { setMessage("O lote pode ter até 512 MB no total."); return; }
    const client = createSupabaseBrowserClient();
    if (!client) { setMessage("Envio indisponível."); return; }

    setBusy(true); setMessage("Conferindo arquivos repetidos…");
    const uploaded: string[] = [];
    try {
      const hashes = new Set<string>();
      const unique: File[] = [];
      for (const file of selected) {
        const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
        const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
        if (hashes.has(hash)) continue;
        hashes.add(hash);
        unique.push(file);
      }

      const materials: { title: string; kind: "post"; object_path: string; mime_type: string; size: number }[] = [];
      for (const [index, file] of unique.entries()) {
        const ext = TYPES[file.type];
        const path = `materiais/${crypto.randomUUID()}.${ext}`;
        setMessage(`Enviando arte ${index + 1} de ${unique.length}…`);
        const { error } = await client.storage.from("marketing-materials").upload(path, file, { contentType: file.type, upsert: false, cacheControl: "86400" });
        if (error) {
          const cleaned = uploaded.length ? await client.storage.from("marketing-materials").remove(uploaded) : { error: null };
          setMessage(cleaned.error ? `Falhou o envio de “${file.name}”; alguns arquivos temporários precisam de limpeza.` : `Falhou o envio de “${file.name}”. Nenhum material foi publicado; tente novamente.`);
          return;
        }
        uploaded.push(path);
        materials.push({ title: opticalTitle(file.name), kind: "post", object_path: path, mime_type: file.type, size: file.size });
      }

      setMessage(`Publicando ${materials.length} artes para óticas…`);
      const result = await publishOpticalMaterialBatch(materials);
      if (!result.ok) {
        const cleaned = await client.storage.from("marketing-materials").remove(uploaded);
        setMessage(cleaned.error ? "A publicação falhou; alguns arquivos temporários precisam de limpeza." : result.message ?? "Não foi possível publicar o lote.");
        return;
      }
      form.reset(); setFiles([]); router.refresh();
      const duplicates = selected.length - unique.length;
      setMessage(`${result.count ?? materials.length} artes publicadas para óticas.${duplicates ? ` ${duplicates} repetidas ignoradas.` : ""}`);
    } catch {
      if (uploaded.length) {
        const cleaned = await client.storage.from("marketing-materials").remove(uploaded);
        setMessage(cleaned.error ? "O envio foi interrompido; alguns arquivos temporários precisam de limpeza." : "O envio foi interrompido. Nenhum material foi publicado; tente novamente.");
      } else setMessage("Não foi possível conferir ou enviar os arquivos. Tente novamente.");
    } finally { setBusy(false); }
  }

  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  return <form onSubmit={submit} className="decision-form material-form">
    <label className="batch-drop"><ImagePlus size={20} /><span>Escolher artes de ótica (PNG, JPG ou WebP; até 100 arquivos)</span>
      <input type="file" name="files" accept="image/png,image/jpeg,image/webp" multiple required onChange={(event) => { setFiles(Array.from(event.target.files ?? [])); setMessage(""); }} /></label>
    {files.length > 0 && <p className="form-microcopy" aria-live="polite">{files.length} arquivos selecionados · {formatBytes(totalBytes)}. Arquivos repetidos pelo conteúdo serão ignorados.</p>}
    {message && <p className={message.includes("publicadas para óticas") ? "info-banner" : "form-error"} role="status" aria-live="polite">{message}</p>}
    <button className="button-primary" type="submit" disabled={busy || !files.length}>{busy ? <LoaderCircle size={14} className="spin" /> : null} Publicar lote de ótica</button>
  </form>;
}

/** Preview of the chosen local file (object URL, not optimizable by next/image). */
function LocalPreview({ src }: { src: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- local object URL preview.
  return <img src={src} alt="" className="material-preview-small" />;
}
