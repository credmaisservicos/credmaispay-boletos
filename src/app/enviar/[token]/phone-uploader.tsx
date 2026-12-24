"use client";

import { useState } from "react";
import { Camera, CheckCircle2, FileUp, LoaderCircle } from "lucide-react";
import { phoneChecklist, phoneDocumentSlotsFor } from "@/lib/uploads/phone-checklist";
import { compressImage, photoQualityWarning } from "@/lib/ui/image";
import { monthBefore } from "@/lib/ui/dates";
import { formatDateTime, formatMonth } from "@/lib/ui/labels";

const ERRORS: Record<string, string> = {
  expired: "Este link de fotos venceu. Fale com a loja (ou com quem te atendeu) para receber outro.", too_large: "Arquivo muito grande (máximo 20 MB).",
  identity_too_large: "O documento de identidade deve ter até 15 MiB para a validação facial.",
  invalid_type: "Envie foto (JPG/PNG) ou PDF.", too_many: "Limite de arquivos atingido.",
};
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_IDENTITY_BYTES = 15 * 1024 * 1024;

/** One row per document: take a photo or pick a file (gallery or PDF from the bank app); the photo is shrunk and sent. */
export function PhoneUploader({ token, initial, expiresAt, only = [], pdfSlots = [], company = false, initiallyClosed = false, statementReference }: { token: string; initial: string[]; expiresAt: string; only?: string[]; pdfSlots?: string[]; company?: boolean; initiallyClosed?: boolean; statementReference?: string | null }) {
  const available = phoneDocumentSlotsFor(company);
  const slots = only.length ? available.filter((item) => only.includes(item.slot)) : available;
  const [closed, setClosed] = useState(initiallyClosed);
  const [done, setDone] = useState<Set<string>>(new Set(initial));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ slot: string; message: string } | null>(null);
  // Dark or blurry photo warning per slot (checked on the phone, never blocks the upload).
  const [warnings, setWarnings] = useState<Record<string, string>>({});

  async function send(slot: string, original: File | undefined) {
    if (!original) return;
    if (pdfSlots.includes(slot) && original.type !== "application/pdf") { setError({ slot, message: "Envie os meses reunidos em um PDF." }); return; }
    if (busy) { setError({ slot, message: "Aguarde o envio anterior terminar e escolha o arquivo de novo." }); return; }
    const maxBytes = slot === "identity" ? MAX_IDENTITY_BYTES : MAX_FILE_BYTES;
    const sizeError = slot === "identity" ? "O documento de identidade deve ter até 15 MiB." : "O arquivo deve ter até 20 MB.";
    if (original.size > maxBytes) { setError({ slot, message: sizeError }); return; }
    setBusy(slot); setError(null);
    try {
      const [file, warning] = await Promise.all([compressImage(original), photoQualityWarning(original)]);
      if (file.size > maxBytes) throw new Error(sizeError);
      setWarnings((current) => ({ ...current, [slot]: warning }));
      const body = new FormData();
      body.set("slot", slot);
      body.set("file", file);
      const response = await fetch(`/api/enviar/${token}`, { method: "POST", body });
      const result = await response.json().catch(() => ({})) as { ok?: boolean; error?: string; closed?: boolean };
      if (result.closed || result.error === "closed") {
        setClosed(true);
        return;
      }
      if (!response.ok || !result.ok) throw new Error(ERRORS[result.error ?? ""] ?? "Não foi possível enviar. Confira a internet e tente de novo.");
      setDone((current) => new Set(current).add(slot));
    } catch (cause) {
      setError({ slot, message: cause instanceof Error && cause.message !== "Failed to fetch" ? cause.message : "Sem conexão. Confira a internet e tente de novo." });
    } finally {
      setBusy(null);
    }
  }

  if (closed) return <p className="info-banner" role="status">O envio desta ficha foi encerrado. Para corrigir um documento, fale com a loja.</p>;

  const sent = slots.filter((item) => done.has(item.slot)).length;
  const required = phoneChecklist(done, company);
  const picker = (slot: string, camera: boolean) => <label className="button-secondary file-pick">
    {busy === slot ? <LoaderCircle size={14} className="spin" /> : camera ? <Camera size={14} /> : <FileUp size={14} />} {camera ? (done.has(slot) ? "Trocar foto" : "Tirar foto") : "Escolher arquivo"}
    <input type="file" accept={pdfSlots.includes(slot) ? "application/pdf" : "image/*,application/pdf"} {...(camera ? { capture: "environment" as const } : {})} aria-disabled={Boolean(busy)} aria-describedby={error?.slot === slot ? `upload-error-${slot}` : undefined} onChange={(event) => { void send(slot, event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
  </label>;

  return <div className="phone-upload">
    {!only.length && <ul className="doc-checklist" aria-label="Documentos obrigatórios">{required.map((item) => <li key={item.label} className={item.done ? "is-done" : ""}>
      {item.done ? <CheckCircle2 size={14} aria-hidden /> : <Camera size={14} aria-hidden />}<span>{item.label}<small>{item.done ? "Enviado" : item.detail ? `Falta · ${item.detail}` : "Falta"}</small></span>
    </li>)}</ul>}
    <ul>{slots.map(({ slot, label }) => <li key={slot} className={done.has(slot) ? "is-done" : ""}>
      <span>{done.has(slot) ? <CheckCircle2 size={16} /> : <Camera size={16} />} {pdfSlots.includes(slot) ? "Extratos de vários meses em PDF" : label}
        {statementReference && slot.startsWith("bank_statement_") && <small>{formatMonth(monthBefore(statementReference, Number(slot.slice(-1))) + "-01")}</small>}
      </span>
      <span className="inline-actions">{!pdfSlots.includes(slot) && picker(slot, true)}{picker(slot, false)}</span>
      {warnings[slot] && <small className="field-warning">{warnings[slot]}</small>}
      {error?.slot === slot && <p className="form-error" id={`upload-error-${slot}`} role="alert">{error.message}</p>}
    </li>)}</ul>
    {sent >= slots.length && <p className="info-banner" role="status">Todos os arquivos solicitados chegaram. Pode fechar esta página. A loja vai conferir os arquivos e avisar se faltar algo.</p>}
    <p className="form-microcopy">{sent} de {slots.length} enviados · link válido até {formatDateTime(expiresAt)}.</p>
  </div>;
}
