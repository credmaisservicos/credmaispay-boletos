"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileSignature, Loader2 } from "lucide-react";
import { entryIssueMessage } from "@/lib/billing/entry-payment";
import { CaptureForm } from "@/app/identidade/[token]/capture-form";
import { watchContractIdentity, type IdentityStatus } from "./contract-identity-watch";
import { HoldToAccept } from "@/components/contracts/hold-to-accept";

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
  const [identityStatus, setIdentityStatus] = useState<IdentityStatus>("checking");
  const [checkNumber, setCheckNumber] = useState(0);
  const canSign = identityStatus === "not_required" || identityStatus === "ready";
  const helpHref = `/cliente/atendimento?compra=${encodeURIComponent(saleId)}&assunto=duvida#novo`;
  const loginHref = `/cliente?${new URLSearchParams({ confirmar_compra: saleId })}`;

  useEffect(() => watchContractIdentity(saleId, setIdentityStatus), [saleId, checkNumber]);

  function checkAgain(state: IdentityStatus = "checking") {
    setMessage("");
    setIdentityStatus(state);
    setCheckNumber(n => n + 1);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !canSign || requiresCode) return;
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
      if (data.result === "identity_required") { checkAgain(); return; }
      if (data.result === "recent_auth_required" || data.result === "invalid_session") { setRequiresCode(true); return; }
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
  if (!canSign) return <section className="acc-form" aria-label="Confirmação de identidade">
    <div className="acc-form-heading"><h3>Confirmação de identidade</h3></div>
    {identityStatus === "checking" && <p className="acc-note" role="status">Consultando a situação deste contrato…</p>}
    {(identityStatus === "collect" || identityStatus === "expired") && <div className="acc-identity">
      <h4>Confirme sua identidade com a câmera</h4>
      <p>{identityStatus === "expired" ? "A conferência anterior expirou. Tire novas fotos do rosto para continuar." : "Usaremos o documento que você enviou na ficha."}</p>
      <CaptureForm token="" sessionContract={{ saleId }} onSessionStatus={state => {
        if (state === "no_document" || state === "invalid_session" || state === "closed") setIdentityStatus(state);
        else checkAgain(state === "pending_review" ? "pending_review" : "checking");
      }} />
    </div>}
    {identityStatus === "pending_review" && <p className="acc-note" role="status">Fotos recebidas. A análise está em andamento. Esta página consulta o resultado por até quatro minutos.</p>}
    {identityStatus === "paused" && <p className="acc-note" role="status">A atualização automática foi pausada. Consulte o resultado agora ou volte a esta compra mais tarde. O contrato ainda precisa do seu aceite.</p>}
    {identityStatus === "no_document" && <p className="acc-note" role="status">Não encontramos uma foto compatível do documento na ficha. Se você enviou um PDF, peça à loja o link de aceite desta compra. Nele, envie a foto do RG ou da CNH em JPG ou PNG e faça a conferência facial. Não envie fotos pelo chat.</p>}
    {identityStatus === "invalid_session" && <Link className="acc-btn" href={loginHref}>Sessão encerrada. Entrar novamente</Link>}
    {identityStatus === "closed" && <button type="button" className="acc-btn" onClick={() => router.refresh()}>Contrato indisponível. Atualizar compra</button>}
    {identityStatus === "unavailable" && <p className="acc-error" role="alert">Não foi possível consultar a identidade. Confira a conexão e tente de novo.</p>}
    {["pending_review", "paused", "unavailable", "no_document"].includes(identityStatus) &&
      <button type="button" className="acc-btn" onClick={() => checkAgain()}>Atualizar situação</button>}
    {identityStatus !== "checking" && <Link className="acc-btn" href={helpHref}>Pedir ajuda com esta compra</Link>}
  </section>;

  return <form onSubmit={submit} className="acc-form" aria-busy={busy}>
    <div className="acc-form-heading"><h3>Confirme seu aceite</h3></div>
    {identityStatus === "ready" && <p className="acc-note" role="status">Identidade confirmada. Leia o termo antes de aceitar.</p>}
    <label className="acc-check"><input type="checkbox" name="accepted" required disabled={busy} /> <span>Li o termo completo e concordo com as condições da compra e do crédito.</span></label>
    <div className="acc-field"><label htmlFor="accept-name">Confirme seu nome completo</label>
      <input id="accept-name" name="full_name" required minLength={5} maxLength={180} autoComplete="name" defaultValue={defaultName} /></div>
    {requiresCode ? <div className="capp-form">
      <p className="acc-error" role="alert">Para assinar, confirme seu acesso com um novo código.</p>
      <Link className="capp-button" href={loginHref}>Confirmar com código</Link>
    </div> : <HoldToAccept busy={busy} label={busy ? "Registrando…" : "Aceitar contrato"} icon={busy ? <Loader2 size={20} className="acc-spin" aria-hidden /> : <FileSignature size={20} aria-hidden />} />}
    {message && <p className="acc-error" role="alert">{message}</p>}
    <p className="acc-note">Ao confirmar, registramos seu nome, data, hora, IP e a versão exata do termo. Aceitar não realiza um pagamento.</p>
  </form>;
}
