"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Paperclip, QrCode } from "lucide-react";
import { createUploadSession } from "@/app/actions/flow";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export type PhoneFile = { object_path: string; mime_type: string; file_size_bytes: number };

/**
 * Two ways to send the documents: "continue here" (file fields on this device) or "continue on the
 * phone" (QR code). Photos taken on the phone show up here (polling the session files, readable only
 * by this store) and are used in place of the file fields at submit.
 */
export function PhoneUploadPanel({ onFiles, onModeChange, slots }: { onFiles: (files: Record<string, PhoneFile>) => void; onModeChange?: (mode: "here" | "phone") => void; slots?: string[] }) {
  const [mode, setMode] = useState<"here" | "phone">("here");
  const [qr, setQr] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function choosePhone() {
    setMode("phone"); onModeChange?.("phone");
    if (sessionId) return;
    setBusy(true); setMessage("");
    // A page opened before a new version was published can no longer call the server: ask for a reload.
    const result = await createUploadSession().catch(() => ({ ok: false, url: "", sessionId: "", message: "O sistema foi atualizado ou a conexão caiu. Recarregue a página e tente de novo." }));
    setBusy(false);
    if (!result.ok || !result.url || !result.sessionId) { setMessage(result.message ?? "Não foi possível gerar o QR code."); return; }
    // When only some documents were requested, the phone shows only those.
    const link = slots?.length ? `${result.url}?pedidos=${slots.join(",")}` : result.url;
    setUrl(link);
    setSessionId(result.sessionId);
    setQr(await QRCode.toDataURL(link, { margin: 1, width: 220 }));
  }

  useEffect(() => {
    if (!sessionId) return;
    const client = createSupabaseBrowserClient();
    if (!client) return;
    let stopped = false;
    const poll = async () => {
      const { data } = await client.from("upload_session_files").select("slot, object_path, mime_type, file_size_bytes, created_at").eq("session_id", sessionId).order("created_at");
      if (stopped || !data) return;
      // The latest photo of each slot wins.
      const files: Record<string, PhoneFile> = {};
      for (const row of data) files[row.slot] = { object_path: row.object_path, mime_type: row.mime_type, file_size_bytes: Number(row.file_size_bytes) };
      setCount(Object.keys(files).length);
      onFiles(files);
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [sessionId, onFiles]);

  return <div className="phone-panel">
    <div className="upload-mode" role="radiogroup" aria-label="Como enviar os documentos">
      <button type="button" role="radio" aria-checked={mode === "here"} className={mode === "here" ? "is-active" : ""} onClick={() => { setMode("here"); onModeChange?.("here"); }}>
        <Paperclip size={16} /><span><strong>Neste aparelho</strong><small>Escolher arquivo ou tirar foto aqui</small></span></button>
      <button type="button" role="radio" aria-checked={mode === "phone"} className={mode === "phone" ? "is-active" : ""} onClick={() => void choosePhone()} disabled={busy}>
        <QrCode size={16} /><span><strong>Usar outro celular</strong><small>{busy ? "Gerando o QR code…" : "Mostra um QR code para tirar as fotos em outro aparelho"}</small></span></button>
    </div>
    {mode === "phone" && qr && <div className="phone-panel-qr">
      {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
      <img src={qr} alt="QR code para enviar os documentos pelo celular" width={160} height={160} />
      <div><strong>Aponte a câmera do celular para o QR code</strong>
        <p className="form-microcopy">Abra o link, tire a foto de cada documento e ela aparece aqui na hora. Vale 30 minutos.</p>
        <p className="form-microcopy"><strong>{count ? `${count} documento(s) recebido(s) pelo celular.` : "Aguardando as fotos…"}</strong></p>
        <a className="table-link" href={url} target="_blank" rel="noreferrer">Abrir o link neste aparelho</a></div>
    </div>}
    {message && <p className="form-error" role="alert">{message}</p>}
  </div>;
}
