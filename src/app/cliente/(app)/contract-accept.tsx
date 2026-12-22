"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileSignature, Loader2 } from "lucide-react";
import { entryIssueMessage } from "@/lib/billing/entry-payment";
import { CaptureForm } from "@/app/identidade/[token]/capture-form";

const MESSAGES: Record<string, string> = {
  identity_required: "Conclua a confirmação facial para liberar o aceite do contrato.",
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
  const [identityStatus, setIdentityStatus] = useState("checking");
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const deadline = Date.now() + 4 * 60 * 1000;
    const refresh = async () => {
      try {
        const response = await fetch(`/api/cliente/aceite/identidade?sale_id=${encodeURIComponent(saleId)}`, { cache: "no-store" });
        const payload = await response.json().catch(() => ({}));
        if (!active) return;
        const state = response.ok ? String(payload.state ?? "unavailable")
          : payload.error === "invalid_session" ? "invalid_session"
          : payload.error === "closed" ? "closed" : "unavailable";
        setIdentityStatus(state);
        if (state === "pending_review" && Date.now() < deadline) {
          const delay = Math.min(5_000 * 2 ** Math.min(attempts, 3), 30_000);
          attempts += 1;
          timer = setTimeout(refresh, delay);
        }
      } catch { if (active) setIdentityStatus("unavailable"); }
    };
    void refresh();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [saleId]);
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
  const identityRequired = !["not_required", "ready"].includes(identityStatus);
  return <form onSubmit={submit} className="acc-form" aria-busy={busy}>
    <div className="acc-form-heading"><h3>Confirme seu aceite</h3></div>
    {identityStatus === "checking" && <p className="acc-note" role="status">Verificando se este contrato precisa de confirmação facial…</p>}
    {(identityStatus === "collect" || identityStatus === "expired") && <div className="acc-identity"><h4>Confirme sua identidade com a câmera</h4><p>{identityStatus === "expired" ? "A conferência anterior expirou. Faça uma nova captura para continuar; não é necessário enviar o documento novamente." : "Usaremos o documento que você já enviou na ficha. Não é necessário enviá-lo novamente."}</p><CaptureForm token="" sessionContract={{ saleId }} onSessionStatus={setIdentityStatus} /></div>}
    {identityStatus === "pending_review" && <p className="acc-error" role="status">Recebemos sua facial. A conferência está em análise; o aceite ficará disponível quando ela for concluída. Você pode voltar mais tarde sem recarregar esta página.</p>}
    {identityStatus === "no_document" && <p className="acc-error" role="alert">Não encontramos uma imagem de documento na ficha. Fale com a loja para atualizar o cadastro.</p>}
    {identityStatus === "invalid_session" && <p className="acc-error" role="alert">Sua sessão expirou. Entre novamente para continuar.</p>}
    {identityStatus === "closed" && <p className="acc-error" role="status">Este contrato não está mais pendente. Atualize a página para ver a situação.</p>}
    {identityStatus === "unavailable" && <p className="acc-error" role="alert">Não foi possível verificar a identidade agora. Recarregue a página em alguns instantes.</p>}
    <label className="acc-check"><input type="checkbox" name="accepted" required disabled={busy} /> <span>Li o termo completo e concordo com as condições da compra e do crédito.</span></label>
    <div className="acc-field"><label htmlFor="accept-name">Confirme seu nome completo</label>
      <input id="accept-name" name="full_name" required minLength={5} maxLength={180} autoComplete="name" defaultValue={defaultName} /></div>
    {requiresCode ? <div className="capp-form">
      <p className="acc-error" role="alert">Para assinar, confirme seu acesso com um novo código.</p>
      <Link className="capp-button" href={`/cliente?${new URLSearchParams({ confirmar_compra: saleId })}`}>Confirmar com código</Link>
    </div> : <button className="acc-submit" type="submit" disabled={busy || identityRequired}>{busy ? <Loader2 size={20} className="acc-spin" aria-hidden /> : <FileSignature size={20} aria-hidden />} {busy ? "Registrando…" : "Aceitar contrato"}</button>}
    {message && <p className="acc-error" role="alert">{message}</p>}
    <p className="acc-note">Ao confirmar, registramos seu nome, data, hora, IP e a versão exata do termo. Aceitar não realiza um pagamento.</p>
  </form>;
}
