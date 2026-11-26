"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { maskCnpj } from "@/lib/validation/cnpj";

const errors: Record<string, string> = {
  invalid: "Confira os dados. Use o telefone com DDD e um CNPJ válido se estiver cadastrando uma empresa.",
  invalid_store: "Este link de cadastro está indisponível. Peça à loja para conferir o endereço.",
  wrong_code: "O código não confere. Verifique o e-mail ou solicite outro código.",
  expired: "O código expirou. Solicite outro para continuar.",
  locked: "Este código atingiu o limite de tentativas. Solicite outro.",
  too_many: "Muitas tentativas. Aguarde um pouco antes de tentar novamente.",
  delivery_unavailable: "O envio por e-mail está indisponível. Tente novamente mais tarde.",
};

export function RegistrationForm({ slug }: { slug?: string }) {
  const [draft, setDraft] = useState({ name: "", email: "", phone: "", cnpj: "" });
  const [challenge, setChallenge] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const codeInput = useRef<HTMLInputElement>(null);
  useEffect(() => { if (challenge) codeInput.current?.focus(); }, [challenge]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const values = { name: String(fields.get("name") ?? ""), email: String(fields.get("email") ?? ""), phone: String(fields.get("phone") ?? ""), cnpj: String(fields.get("cnpj") ?? "") };
    if (!challenge) setDraft(values);
    const body = challenge ? { action: "confirm", challenge, code: fields.get("code") } : { action: "start", slug, signup: Boolean(slug), ...values };
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/cliente/cadastro", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json();
      if (response.ok && challenge && result.ok) { window.location.replace("/cliente/inicio"); return; }
      if (response.ok && !challenge && typeof result.challenge === "string") { setChallenge(result.challenge); return; }
      setError(errors[result.error] ?? "Não foi possível continuar. Tente novamente.");
    } catch { setError("Não foi possível continuar. Confira sua conexão e tente novamente."); }
    finally { setPending(false); }
  }

  return <form key={challenge ? "confirm" : "start"} className="capp-form" onSubmit={submit}>
    {challenge ? <>
      <p className="capp-toast" role="status">Confira a caixa de entrada e o spam de {draft.email}. O código vale por 10 minutos.</p>
      <label htmlFor="registration-code">Código de 6 números</label>
      <input ref={codeInput} id="registration-code" name="code" className="capp-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
    </> : <>
      {slug && <>
        <label htmlFor="registration-name">Nome completo</label>
        <input id="registration-name" name="name" autoComplete="name" minLength={2} maxLength={180} defaultValue={draft.name} required />
      </>}
      <label htmlFor="registration-email">E-mail</label>
      <input id="registration-email" name="email" type="email" autoComplete="email" maxLength={254} defaultValue={draft.email} required />
      {slug && <>
        <label htmlFor="registration-phone">Celular com DDD</label>
        <input id="registration-phone" name="phone" type="tel" autoComplete="tel" maxLength={22} defaultValue={draft.phone} required />
        <label htmlFor="registration-cnpj">CNPJ (para empresas)</label>
        <input id="registration-cnpj" name="cnpj" autoComplete="off" maxLength={18} defaultValue={draft.cnpj} onChange={(event) => { event.currentTarget.value = maskCnpj(event.currentTarget.value); }} />
        <p className="capp-footnote">A loja que enviou o link recebe seu cadastro e pode falar com você sobre crédito. <Link href="/privacidade">Política de privacidade</Link></p>
      </>}
    </>}
    {error && <p className="capp-toast is-bad" role="alert">{error}</p>}
    <button type="submit" className="capp-button" disabled={pending}>{pending ? "Aguarde…" : challenge ? "Confirmar e entrar" : "Receber código por e-mail"}</button>
    {challenge && <button type="button" className="capp-link-button action-control" disabled={pending} onClick={() => { setChallenge(""); setError(""); }}>Trocar e-mail ou pedir outro código</button>}
  </form>;
}
