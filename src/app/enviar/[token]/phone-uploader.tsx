"use client";

import { useState } from "react";
import { Camera, CheckCircle2, FileUp, LoaderCircle } from "lucide-react";
import { phoneChecklist } from "@/lib/uploads/phone-checklist";
import { compressImage, photoQualityWarning } from "@/lib/ui/image";

const SLOTS = [
  { slot: "identity", label: "RG ou CNH (frente e verso na mesma foto)" },
  { slot: "address", label: "Comprovante de endereço" },
  { slot: "bank_statement_1", label: "Extrato bancário (mês mais recente)" },
  { slot: "bank_statement_2", label: "Extrato do mês anterior" },
  { slot: "bank_statement_3", label: "Extrato de 2 meses antes" },
  { slot: "payslip", label: "Holerite ou outro comprovante de renda" },
];
const ERRORS: Record<string, string> = {
  expired: "Este link de fotos venceu. Fale com a loja (ou com quem te atendeu) para receber outro.", too_large: "Arquivo muito grande (máximo 20 MB).",
  identity_too_large: "O documento de identidade deve ter até 15 MiB para a validação facial.",
  invalid_type: "Envie foto (JPG/PNG) ou PDF.", too_many: "Limite de arquivos atingido.",
};
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_IDENTITY_BYTES = 15 * 1024 * 1024;

/** One row per document: take a photo or pick a file (gallery or PDF from the bank app); the photo is shrunk and sent. */
export function PhoneUploader({ token, initial, expiresAt, only = [] }: { token: string; initial: string[]; expiresAt: string; only?: string[] }) {
  const slots = only.length ? SLOTS.filter((item) => only.includes(item.slot)) : SLOTS;
  const [done, setDone] = useState<Set<string>>(new Set(initial));
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  // Dark or blurry photo warning per slot (checked on the phone, never blocks the upload).
  const [warnings, setWarnings] = useState<Record<string, string>>({});

  async function send(slot: string, original: File | undefined) {
    if (!original) return;
    if (busy) { setMessage("Aguarde o envio anterior terminar e escolha o arquivo de novo."); return; }
    const maxBytes = slot === "identity" ? MAX_IDENTITY_BYTES : MAX_FILE_BYTES;
    const sizeError = slot === "identity" ? "O documento de identidade deve ter até 15 MiB." : "O arquivo deve ter até 20 MB.";
    if (original.size > maxBytes) { setMessage(sizeError); return; }
    setBusy(slot); setMessage("");
    try {
      const [file, warning] = await Promise.all([compressImage(original), photoQualityWarning(original)]);
      if (file.size > maxBytes) throw new Error(sizeError);
      setWarnings((current) => ({ ...current, [slot]: warning }));
      const body = new FormData();
      body.set("slot", slot);
      body.set("file", file);
      const response = await fetch(`/api/enviar/${token}`, { method: "POST", body });
      const result = await response.json().catch(() => ({})) as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) throw new Error(ERRORS[result.error ?? ""] ?? "Não foi possível enviar. Confira a internet e tente de novo.");
      setDone((current) => new Set(current).add(slot));
    } catch (error) {
      setMessage(error instanceof Error && error.message !== "Failed to fetch" ? error.message : "Sem conexão. Confira a internet e tente de novo.");
    } finally {
      setBusy(null);
    }
  }

  const sent = slots.filter((item) => done.has(item.slot)).length;
  const required = phoneChecklist(done);
  const picker = (slot: string, camera: boolean) => <label className="button-secondary file-pick">
    {busy === slot ? <LoaderCircle size={14} className="spin" /> : camera ? <Camera size={14} /> : <FileUp size={14} />} {camera ? (done.has(slot) ? "Trocar foto" : "Tirar foto") : "Escolher arquivo"}
    <input type="file" accept="image/*,application/pdf" {...(camera ? { capture: "environment" as const } : {})} aria-disabled={Boolean(busy)} onChange={(event) => { void send(slot, event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
  </label>;

  return <div className="phone-upload">
    {!only.length && <ul className="doc-checklist" aria-label="Documentos obrigatórios">{required.map((item) => <li key={item.label} className={item.done ? "is-done" : ""}>
      {item.done ? <CheckCircle2 size={14} aria-hidden /> : <Camera size={14} aria-hidden />}<span>{item.label}<small>{item.done ? "Enviado" : item.detail ? `Falta · ${item.detail}` : "Falta"}</small></span>
    </li>)}</ul>}
    <ul>{slots.map(({ slot, label }) => <li key={slot} className={done.has(slot) ? "is-done" : ""}>
      <span>{done.has(slot) ? <CheckCircle2 size={16} /> : <Camera size={16} />} {label}</span>
      <span className="inline-actions">{picker(slot, true)}{picker(slot, false)}</span>
      {warnings[slot] && <small className="field-warning">{warnings[slot]}</small>}
    </li>)}</ul>
    {message && <p className="form-error" role="alert">{message}</p>}
    {sent >= slots.length && <p className="info-banner" role="status">Pronto! Todas as fotos chegaram. Pode fechar esta página. A loja vai conferir os arquivos e avisar se faltar algo; se precisar de uma selfie, ela enviará um link separado.</p>}
    <p className="form-microcopy">{sent} de {slots.length} enviados · link válido até {new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(expiresAt))}.</p>
  </div>;
}
