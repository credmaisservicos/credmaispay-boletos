"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FileSignature, Loader2 } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const MESSAGES: Record<string, string> = {
  consent_required: "Marque a caixa para confirmar que leu e concorda com o contrato.",
  name_mismatch: "O nome digitado não confere com o cadastro. Digite seu nome completo, como no documento.",
  text_changed: "O texto do contrato foi atualizado. Recarregue a página e leia a versão nova.",
  already_accepted: "Este contrato já foi aceito.",
  invalid_link: "Este link não está mais ativo.",
  no_contract: "Não há contrato pendente para esta compra.",
};

/**
 * Acceptance is sent straight from the browser to the database (anon key + link token), so the IP
 * and user agent recorded are the customer's, read from the request headers by the database.
 */
export function ContractAcceptForm({ token, sha256 }: { token: string; sha256: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    const client = createSupabaseBrowserClient();
    if (!client) { setMessage("Não foi possível carregar a conexão. Atualize a página antes de tentar novamente."); return; }
    const form = new FormData(event.currentTarget);
    const name = String(form.get("full_name") ?? "");
    const accepted = form.get("accepted") === "on";
    setBusy(true);
    let data: string | null, error: unknown;
    try { ({ data, error } = await client.rpc("portal_accept_contract", { p_token: token, p_full_name: name, p_sha256: sha256, p_accepted: accepted })); }
    catch { setBusy(false); setMessage("Sem conexão. Confira a internet e tente novamente. Seu aceite ainda não foi confirmado."); return; }
    if (error) { setBusy(false); setMessage("Não foi possível registrar o aceite agora. Tente novamente."); return; }
    if (data !== "accepted") { setBusy(false); setMessage(MESSAGES[String(data)] ?? "Não foi possível registrar o aceite."); return; }
    // Same page with ?aceito=1: the server shows the success screen with the next step (entry Pix).
    router.replace(`/c/${token}?aceito=1`);
    window.scrollTo({ top: 0 });
  }

  return <form onSubmit={submit} className="acc-form" aria-busy={busy}>
    <div className="acc-form-heading"><h3>Confirme seu aceite</h3><p>Leia o termo, confira seu nome e confirme se estiver de acordo.</p></div>
    <label className="acc-check"><input type="checkbox" name="accepted" required disabled={busy} /> <span>Li o termo completo e concordo com as condições da compra e do crédito.</span></label>
    <div className="acc-field"><label htmlFor="contract-name">Seu nome completo</label><input id="contract-name" name="full_name" required minLength={5} maxLength={180} autoComplete="name" /></div>
    <button className="acc-submit" type="submit" disabled={busy}>{busy ? <Loader2 size={20} className="acc-spin" aria-hidden /> : <FileSignature size={20} aria-hidden />} {busy ? "Registrando…" : "Aceitar contrato"}</button>
    {message && <p className="acc-error" role="alert">{message}</p>}
    <p className="acc-note">Ao confirmar, registramos seu nome, data, hora, IP e a versão exata do termo. Aceitar não realiza um pagamento.</p>
  </form>;
}
