"use client";

import { useState } from "react";
import { Camera, CheckCircle2, LoaderCircle } from "lucide-react";
import { compressImage } from "@/lib/ui/image";

const SLOTS = [
  { slot: "identity", label: "RG ou CNH (frente e verso na mesma foto)" },
  { slot: "address", label: "Comprovante de endereço" },
  { slot: "bank_statement_1", label: "Extrato bancário (mês mais recente)" },
  { slot: "bank_statement_2", label: "Extrato bancário (mês anterior)" },
  { slot: "bank_statement_3", label: "Extrato bancário (2 meses antes)" },
  { slot: "payslip", label: "Holerite ou comprovante de renda" },
];
const ERRORS: Record<string, string> = {
  expired: "O QR code expirou. Peça um novo na loja.", too_large: "Arquivo muito grande (máximo 20 MB).",
  invalid_type: "Envie foto (JPG/PNG) ou PDF.", too_many: "Limite de arquivos atingido.",
};

/** One button per document: opens the camera, shrinks the photo and sends it. */
export function PhoneUploader({ token, initial, expiresAt, only = [] }: { token: string; initial: string[]; expiresAt: string; only?: string[] }) {
  const slots = only.length ? SLOTS.filter((item) => only.includes(item.slot)) : SLOTS;
  const [done, setDone] = useState<Set<string>>(new Set(initial));
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  async function send(slot: string, original: File | undefined) {
    if (!original) return;
    setBusy(slot); setMessage("");
    try {
      const file = await compressImage(original);
      const body = new FormData();
      body.set("slot", slot);
      body.set("file", file);
      const response = await fetch(`/api/enviar/${token}`, { method: "POST", body });
      const result = await response.json().catch(() => ({})) as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) throw new Error(ERRORS[result.error ?? ""] ?? "Não foi possível enviar. Tente de novo.");
      setDone((current) => new Set(current).add(slot));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Falha no envio.");
    } finally {
      setBusy(null);
    }
  }

  return <div className="phone-upload">
    <ul>{slots.map(({ slot, label }) => <li key={slot} className={done.has(slot) ? "is-done" : ""}>
      <span>{done.has(slot) ? <CheckCircle2 size={16} /> : <Camera size={16} />} {label}</span>
      <label className="button-secondary">
        {busy === slot ? <LoaderCircle size={14} className="spin" /> : done.has(slot) ? "Trocar" : "Tirar foto"}
        <input type="file" accept="image/*,application/pdf" capture="environment" hidden disabled={Boolean(busy)} onChange={(event) => { void send(slot, event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
      </label>
    </li>)}</ul>
    {message && <p className="form-error" role="alert">{message}</p>}
    <p className="form-microcopy">{slots.filter((item) => done.has(item.slot)).length} de {slots.length} enviados · válido até {new Intl.DateTimeFormat("pt-BR", { timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(expiresAt))}. Quando terminar, a loja confere e envia a ficha.</p>
  </div>;
}
