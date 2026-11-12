"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FileSignature, Loader2 } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const MESSAGES: Record<string, string> = {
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
    if (!client) return;
    const name = String(new FormData(event.currentTarget).get("full_name") ?? "");
    setBusy(true);
    const { data, error } = await client.rpc("portal_accept_contract", { p_token: token, p_full_name: name, p_sha256: sha256 });
    if (error) { setBusy(false); setMessage("Não foi possível registrar o aceite agora. Tente novamente."); return; }
    if (data !== "accepted") { setBusy(false); setMessage(MESSAGES[String(data)] ?? "Não foi possível registrar o aceite."); return; }
    // Same page with ?aceito=1: the server shows the success screen with the next step (entry Pix).
    router.replace(`/c/${token}?aceito=1`);
    window.scrollTo({ top: 0 });
  }

  return <form onSubmit={submit} className="acc-form" aria-busy={busy}>
    <label className="acc-check"><input type="checkbox" required /> <span>Li o resumo e concordo com o contrato</span></label>
    <div className="acc-field"><label htmlFor="contract-name">Seu nome completo</label><input id="contract-name" name="full_name" required minLength={5} maxLength={180} autoComplete="name" /></div>
    <button className="acc-submit" type="submit" disabled={busy}>{busy ? <Loader2 size={20} className="acc-spin" aria-hidden /> : <FileSignature size={20} aria-hidden />} {busy ? "Registrando…" : "Aceitar contrato"}</button>
    {message && <p className="acc-error" role="alert">{message}</p>}
    <p className="acc-note">Ficam registrados a data, a hora, o endereço IP e a versão do texto aceito.</p>
  </form>;
}
