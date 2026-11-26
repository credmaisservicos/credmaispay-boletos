"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileSignature, Loader2 } from "lucide-react";
import { entryIssueMessage } from "@/lib/billing/entry-payment";

const MESSAGES: Record<string, string> = {
  identity_required: "A assinatura aguarda a conferência da sua identidade. Fale com a loja onde fez a compra para saber como prosseguir.",
  consent_required: "Marque a caixa para confirmar que leu e concorda com o contrato.",
  name_mismatch: "O nome digitado não confere com o cadastro. Digite seu nome completo, como no documento.",
  text_changed: "O texto do contrato foi atualizado. Recarregue a página.",
  processing: "Estamos registrando o aceite. Aguarde alguns instantes e tente novamente.",
  invalid_session: "Sua sessão terminou. Entre novamente.", no_contract: "Não há contrato pendente para esta compra.",
};

/** Contract acceptance in the app (the server records date, IP, browser and the text hash). */
export function AppContractAccept({ saleId, sha256, defaultName = "", listQuery = "" }: { saleId: string; listQuery?: string; sha256: string; /** Registered name, editable: the server still checks it against the registration. */ defaultName?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [requiresCode, setRequiresCode] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setMessage("");
    const form = new FormData(event.currentTarget);
    const name = String(form.get("full_name") ?? "");
    const accepted = form.get("accepted") === "on";
    let data: { result?: string; entry_charge?: string };
    try {
      const response = await fetch("/api/cliente/aceite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sale_id: saleId, full_name: name, sha256, accepted }) });
      data = await response.json().catch(() => ({}));
    } catch {
      setBusy(false); setMessage("Sem conexão. Confira a internet e toque de novo."); return;
    }
    // On success the button stays busy until the page changes (no second tap).
    if (data.result !== "accepted") {
      setBusy(false);
      if (data.result === "recent_auth_required") { setRequiresCode(true); return; }
      setMessage(MESSAGES[data.result ?? ""] ?? "Não foi possível registrar o aceite.");
      return;
    }
    // Same page with ?aceito=1: the server shows the success screen with the next step (entry Pix).
    const query = new URLSearchParams(listQuery);
    query.set("aceito", "1");
    if (data.entry_charge && entryIssueMessage(data.entry_charge)) query.set("entrada", data.entry_charge);
    router.replace(`/cliente/compras/${saleId}?${query}`);
    window.scrollTo({ top: 0 });
  }
  return <form onSubmit={submit} className="acc-form" aria-busy={busy}>
    <div className="acc-form-heading"><h3>Confirme seu aceite</h3><p>Leia o termo, confira seu nome e confirme se estiver de acordo.</p></div>
    <label className="acc-check"><input type="checkbox" name="accepted" required disabled={busy} /> <span>Li o termo completo e concordo com as condições da compra e do crédito.</span></label>
    <div className="acc-field"><label htmlFor="accept-name">Confirme seu nome completo</label>
      <input id="accept-name" name="full_name" required minLength={5} maxLength={180} autoComplete="name" defaultValue={defaultName} /></div>
    {requiresCode ? <div className="capp-form">
      <p className="acc-error" role="alert">Para assinar, confirme seu acesso com um novo código.</p>
      <Link className="capp-button" href={`/cliente?${new URLSearchParams({ confirmar_compra: saleId })}`}>Confirmar com código</Link>
    </div> : <button className="acc-submit" type="submit" disabled={busy}>{busy ? <Loader2 size={20} className="acc-spin" aria-hidden /> : <FileSignature size={20} aria-hidden />} {busy ? "Registrando…" : "Aceitar contrato"}</button>}
    {message && <p className="acc-error" role="alert">{message}</p>}
    <p className="acc-note">Ao confirmar, registramos seu nome, data, hora, IP e a versão exata do termo. Aceitar não realiza um pagamento.</p>
  </form>;
}
