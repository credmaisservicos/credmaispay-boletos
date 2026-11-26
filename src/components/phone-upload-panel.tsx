"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Paperclip, QrCode } from "lucide-react";
import { createUploadSession } from "@/app/actions/flow";
import { createVisibleTask } from "@/lib/ui/visible-task.mjs";

export type PhoneFile = { object_path: string; mime_type: string; file_size_bytes: number };

/**
 * Two ways to send the documents: "continue here" (file fields on this device) or "continue on the
 * phone" (QR code). Photos taken on the phone show up here (polling the session files, readable only
 * by this store) and are used in place of the file fields at submit.
 */
export function PhoneUploadPanel({ onFiles, onModeChange, slots, pdfSlots, company = false }: { onFiles: (files: Record<string, PhoneFile>) => void; onModeChange?: (mode: "here" | "phone") => void; slots?: string[]; pdfSlots?: string[]; company?: boolean }) {
  const [mode, setMode] = useState<"here" | "phone">("here");
  const [qr, setQr] = useState<{ url: string; image: string } | null>(null);
  const [sessionUrl, setSessionUrl] = useState("");
  const query = [slots?.length ? `pedidos=${slots.join(",")}` : "", pdfSlots?.length ? `pdf=${pdfSlots.join(",")}` : "", company ? "empresa=1" : ""].filter(Boolean).join("&");
  const url = sessionUrl && query ? `${sessionUrl}?${query}` : sessionUrl;
  const qrImage = qr?.url === url ? qr.image : null;
  const [session, setSession] = useState<{ id: string; expiresAt: number } | null>(null);
  const [expired, setExpired] = useState(false);
  const [count, setCount] = useState(0);
  const [message, setMessage] = useState("");
  const [pollMessage, setPollMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const received = useRef<Record<string, PhoneFile>>({});
  const alive = useRef(true);
  const creating = useRef(false);
  const reading = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    if (mode !== "phone" || !url) return;
    let current = true;
    void import("qrcode").then(({ default: QRCode }) => QRCode.toDataURL(url, { margin: 1, width: 220 }))
      .then((image) => { if (current) setQr({ url, image }); })
      .catch(() => { if (current) setMessage("Não foi possível mostrar o QR code. Use o link de envio abaixo."); });
    return () => { current = false; };
  }, [mode, url]);

  const readFiles = useCallback((sessionId: string) => {
    // Final recovery and a poll already in flight must finish in order before renewing the link.
    const next = reading.current.catch(() => {}).then(async () => {
      if (!alive.current) return;
      if (document.visibilityState !== "visible" || !navigator.onLine) throw new Error("upload read paused");
      const { createSupabaseBrowserClient } = await import("@/lib/supabase/client");
      if (!alive.current) return;
      if (document.visibilityState !== "visible" || !navigator.onLine) throw new Error("upload read paused");
      const client = createSupabaseBrowserClient();
      if (!client) throw new Error("upload session unavailable");
      const { data, error } = await client.from("upload_session_files").select("slot, object_path, mime_type, file_size_bytes, created_at").eq("session_id", sessionId).order("created_at");
      if (!alive.current) return;
      if (error || !data) throw new Error("upload files unavailable");
      for (const row of data) received.current[row.slot] = { object_path: row.object_path, mime_type: row.mime_type, file_size_bytes: Number(row.file_size_bytes) };
      setCount(Object.keys(received.current).length);
      onFiles({ ...received.current });
      setPollMessage("");
    });
    reading.current = next;
    return next;
  }, [onFiles]);

  async function choosePhone() {
    setMode("phone"); onModeChange?.("phone");
    if (creating.current || (session && session.expiresAt > Date.now())) return;
    if (session && session.expiresAt <= Date.now()) { setExpired(true); setQr(null); }
    creating.current = true;
    setBusy(true); setMessage("");
    try {
      if (!session || session.expiresAt <= Date.now()) {
        // Files accepted before expiry remain readable; recover them before losing the old session id.
        if (session) await readFiles(session.id);
        if (!alive.current) return;
        if (document.visibilityState !== "visible" || !navigator.onLine) { setMessage("Reconecte e mantenha esta tela aberta para recuperar as fotos e renovar o link."); return; }
        // A page opened before a new deployment can no longer call the action: ask for a reload.
        const result = await createUploadSession().catch(() => ({ ok: false, url: "", sessionId: "", message: "O sistema foi atualizado ou a conexão caiu. Recarregue a página e tente de novo." }));
        if (!alive.current) return;
        if (!result.ok || !result.url || !result.sessionId) { setMessage(result.message ?? "Não foi possível gerar o QR code."); return; }
        const { createSupabaseBrowserClient } = await import("@/lib/supabase/client");
        if (!alive.current) return;
        const client = createSupabaseBrowserClient();
        const validity = client ? await client.from("upload_sessions").select("expires_at").eq("id", result.sessionId).maybeSingle() : null;
        if (!alive.current) return;
        const expiresAt = Date.parse(validity?.data?.expires_at ?? "");
        if (validity?.error || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) { setMessage("Não foi possível confirmar a validade do link. Tente gerar o QR code novamente."); return; }
        setSessionUrl(result.url); setQr(null); setExpired(false);
        setSession({ id: result.sessionId, expiresAt });
      }
    } catch {
      if (alive.current) setMessage("Não foi possível preparar o envio pelo celular agora. Tente novamente.");
    } finally {
      creating.current = false;
      if (alive.current) setBusy(false);
    }
  }

  useEffect(() => {
    if (!session || mode !== "phone") return;
    let recovery: ReturnType<typeof createVisibleTask> | undefined;
    const reportError = () => setPollMessage("Não foi possível conferir novas fotos. Os documentos recebidos foram mantidos. Tentaremos novamente quando a conexão permitir.");
    const polling = createVisibleTask(() => readFiles(session.id), {
      everyMs: 3000, immediate: true, expiresAt: session.expiresAt,
      onExpire: () => {
        setExpired(true);
        // Stop periodic polling, then read once when visible/online, including photos sent while away.
        recovery = createVisibleTask(async () => { await readFiles(session.id); recovery?.stop(); }, {
          immediate: true, onResume: () => recovery?.request(), onError: reportError,
        });
      },
      onError: reportError,
    });
    return () => { polling.stop(); recovery?.stop(); };
  }, [session, mode, readFiles]);

  return <div className="phone-panel">
    <div className="upload-mode" role="radiogroup" aria-label="Como enviar os documentos">
      <button type="button" role="radio" aria-checked={mode === "here"} className={mode === "here" ? "is-active" : ""} onClick={() => { setMode("here"); onModeChange?.("here"); }}>
        <Paperclip size={16} /><span><strong>Neste aparelho</strong><small>Escolher arquivo ou tirar foto aqui</small></span></button>
      <button type="button" role="radio" aria-checked={mode === "phone"} className={mode === "phone" ? "is-active" : ""} onClick={() => void choosePhone()} disabled={busy}>
        <QrCode size={16} /><span><strong>Usar outro celular</strong><small>{busy ? "Gerando o QR code…" : "Mostra um QR code para tirar as fotos em outro aparelho"}</small></span></button>
    </div>
    {mode === "phone" && expired && <p className="form-microcopy" role="status">Este link expirou. Os documentos recebidos foram mantidos. <button type="button" className="table-link" onClick={() => void choosePhone()} disabled={busy}>Gerar novo QR code</button></p>}
    {mode === "phone" && session && !expired && url && <div className="phone-panel-qr">
      {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
      {qrImage && <img src={qrImage} alt="QR code para enviar os documentos pelo celular" width={160} height={160} />}
      <div><strong>{qrImage ? "Aponte a câmera do celular para o QR code" : "Link para enviar os documentos"}</strong>
        <p className="form-microcopy">Abra o link para anexar arquivos ou tirar fotos. Os documentos aparecem aqui. Vale 30 minutos.</p>
        <p className="form-microcopy"><strong>{count ? `${count} documento(s) recebido(s) pelo celular.` : "Aguardando as fotos…"}</strong></p>
        <a className="table-link action-control" href={url} target="_blank" rel="noreferrer">Abrir o link neste aparelho</a></div>
    </div>}
    {(message || (mode === "phone" && pollMessage)) && <p className="form-error" role="alert">{message || pollMessage}</p>}
  </div>;
}
