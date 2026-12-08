"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FileSignature, Loader2 } from "lucide-react";
import { entryIssueMessage } from "@/lib/billing/entry-payment";

const MESSAGES: Record<string, string> = {
  identity_required: "A assinatura aguarda a conferência da sua identidade. Fale com a loja onde fez a compra para saber como prosseguir.",
  consent_required: "Marque a caixa para confirmar que leu e concorda com o contrato.",
  name_mismatch: "O nome digitado não confere com o cadastro. Digite seu nome completo, como no documento.",
  text_changed: "O texto do contrato foi atualizado. Recarregue a página e leia a versão nova.",
  processing: "Estamos registrando o aceite. Aguarde alguns instantes e tente novamente.",
  invalid_link: "Este link não está mais ativo.",
  no_contract: "Não há contrato pendente para esta compra.",
};

/** Acceptance goes through the server so it can hash the exact accepted PDF before recording it. */
export function ContractAcceptForm({ token, sha256 }: { token: string; sha256: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    const form = new FormData(event.currentTarget);
    const name = String(form.get("full_name") ?? "");
    const accepted = form.get("accepted") === "on";
    setBusy(true);
    let data: { result?: string; entry_charge?: string };
    try {
      const response = await fetch("/api/contratos/aceite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, full_name: name, sha256, accepted }),
      });
      data = await response.json();
    } catch {
      setBusy(false);
      setMessage("Sem conexão. Confira a internet e tente novamente. Seu aceite ainda não foi confirmado.");
      return;
    }
    if (data.result !== "accepted") { setBusy(false); setMessage(MESSAGES[data.result ?? ""] ?? "Não foi possível registrar o aceite."); return; }
    const query = new URLSearchParams({ aceito: "1" });
    if (data.entry_charge && entryIssueMessage(data.entry_charge)) query.set("entrada", data.entry_charge);
    router.replace(`/c/${token}?${query}`);
    window.scrollTo({ top: 0 });
  }

  return <form onSubmit={submit} className="acc-form" aria-busy={busy}>
    <div className="acc-form-heading"><h3>Confirme seu aceite</h3><p>Leia o termo, confira seu nome e confirme se estiver de acordo.</p></div>
    <label className="acc-check"><input type="checkbox" name="accepted" required disabled={busy} /> <span>Li o termo completo e concordo com as condições da compra e do crédito.</span></label>
    <div className="acc-field"><label htmlFor="contract-name">Seu nome completo, como no documento</label><input id="contract-name" name="full_name" required minLength={5} maxLength={180} autoComplete="name" /></div>
    <button className="acc-submit" type="submit" disabled={busy}>{busy ? <Loader2 size={20} className="acc-spin" aria-hidden /> : <FileSignature size={20} aria-hidden />} {busy ? "Registrando…" : "Aceitar contrato"}</button>
    {message && <p className="acc-error" role="alert">{message}</p>}
    <p className="acc-note">Ao confirmar, registramos seu nome, data, hora, IP e a versão exata do termo. Aceitar não realiza um pagamento.</p>
  </form>;
}
