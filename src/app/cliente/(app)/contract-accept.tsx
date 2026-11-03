"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FileSignature } from "lucide-react";

const MESSAGES: Record<string, string> = {
  name_mismatch: "O nome digitado não confere com o cadastro. Digite seu nome completo, como no documento.",
  text_changed: "O texto do contrato foi atualizado. Recarregue a página.", already_accepted: "Este contrato já foi aceito.",
  invalid_session: "Sua sessão terminou. Entre novamente.", no_contract: "Não há contrato pendente para esta compra.",
};

/** Contract acceptance in the app (the server records date, IP, browser and the text hash). */
export function AppContractAccept({ saleId, sha256 }: { saleId: string; sha256: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setMessage("");
    const name = String(new FormData(event.currentTarget).get("full_name") ?? "");
    let data: { result?: string };
    try {
      const response = await fetch("/api/cliente/aceite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sale_id: saleId, full_name: name, sha256 }) });
      data = await response.json().catch(() => ({}));
    } catch {
      setBusy(false); setMessage("Sem conexão. Confira a internet e toque de novo."); return;
    }
    setBusy(false);
    if (data.result !== "accepted") { setMessage(MESSAGES[data.result ?? ""] ?? "Não foi possível registrar o aceite."); return; }
    router.refresh();
  }
  return <form onSubmit={submit} className="capp-form">
    <label className="capp-check"><input type="checkbox" required /> Li e concordo com o contrato</label>
    <label htmlFor="accept-name">Seu nome completo</label>
    <input id="accept-name" name="full_name" required minLength={5} maxLength={180} autoComplete="name" />
    <button className="capp-button" type="submit" disabled={busy}><FileSignature size={16} /> {busy ? "Registrando…" : "Aceitar contrato"}</button>
    {message && <p className="form-error" role="alert">{message}</p>}
  </form>;
}
