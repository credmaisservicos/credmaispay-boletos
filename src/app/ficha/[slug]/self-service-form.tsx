"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Camera, CheckCircle2, LoaderCircle } from "lucide-react";
import { fillAddressFromCep, UFS } from "@/lib/ui/cep";
import { customerFieldError } from "@/lib/ui/field-checks";
import { maskCep, maskCpf, maskPhone } from "@/lib/ui/masks";
import { BuyerCompanyFields } from "@/components/buyer-company-fields";
import { TurnstileChallenge } from "@/components/turnstile-challenge";

const ERRORS: Record<string, string> = {
  invalid_cpf: "CPF inválido. Confira os números.",
  too_many: "Recebemos fichas demais deste CPF hoje. Fale com a loja.",
  origin_too_many: "Recebemos muitas fichas desta conexão. Tente mais tarde ou fale com a loja.",
  submission_expired: "O link de envio expirou. Envie a ficha novamente para gerar um novo link.",
  submission_conflict: "Este envio já está ligado a uma ficha com outros dados. Fale com a loja antes de enviar outra.",
  store_not_found: "Esta loja não está disponível.",
  invalid: "Confira estes campos:",
  invalid_buyer_company: "Confira os dados e o CNPJ da empresa compradora.",
  challenge_required: "Conclua a verificação de segurança para enviar a ficha.",
  challenge_unavailable: "A verificação de segurança está temporariamente indisponível. Tente novamente antes de sair desta página.",
};
const LABELS: Record<string, string> = { full_name: "nome completo", cpf: "CPF", phone: "celular", email: "e-mail", birth_date: "nascimento", postal_code: "CEP com 8 dígitos", state: "UF", consent: "autorização" };

ERRORS.invalid_money = "Informe valores em reais válidos para renda e compra.";
LABELS.monthly_income = "renda mensal";
LABELS.amount = "valor aproximado";
LABELS.buyer_type = "tipo de comprador";
LABELS.buyer_cnpj = "CNPJ da empresa";
LABELS.buyer_legal_name = "razão social";
LABELS.buyer_address = "endereço da empresa";

const OPTIONAL_FIELDS = new Set(["email", "postal_code", "state", "monthly_income"]);

/** Customer self-service credit form: data first, then the document photos (phone camera). */
export function SelfServiceForm({ slug, storeName, source = "", referral = "", allowCompanyBuyer = false, turnstileSiteKey }: { slug: string; storeName: string; source?: string; referral?: string; allowCompanyBuyer?: boolean; turnstileSiteKey?: string }) {
  const [buyerType, setBuyerType] = useState(allowCompanyBuyer ? "company" : "individual");
  const company = buyerType === "company";
  const [cpf, setCpf] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [invalidFields, setInvalidFields] = useState<string[]>([]);
  const [cpfError, setCpfError] = useState("");
  const [optionalOpen, setOptionalOpen] = useState(false);
  const [uploadUrl, setUploadUrl] = useState<string | null>(null);
  const [challenge, setChallenge] = useState("");
  const [challengeAttempt, setChallengeAttempt] = useState(0);
  const submissionToken = useRef<string | null>(null);
  const confirmation = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (uploadUrl) confirmation.current?.focus(); }, [uploadUrl]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (turnstileSiteKey && !challenge) { setMessage(ERRORS.challenge_required); return; }
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const data = Object.fromEntries([...form.entries()].map(([key, value]) => [key, String(value)]));
    const storageKey = `credmaispay:ficha:${slug}`;
    let token = submissionToken.current;
    if (!token) {
      try { token = sessionStorage.getItem(storageKey); } catch { /* Private browsing may disable session storage. */ }
      if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        token = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      }
      submissionToken.current = token;
      try { sessionStorage.setItem(storageKey, token); } catch { /* The in-memory token still protects retries in this page. */ }
    }
    setBusy(true); setMessage(""); setInvalidFields([]);
    let result: { ok?: boolean; upload_url?: string; error?: string; fields?: string[] };
    try {
      const response = await fetch(`/api/ficha/${slug}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...data, source, referral, submission_token: token, challenge, consent: data.consent === "yes" }) });
      result = await response.json().catch(() => ({}));
    } catch {
      setBusy(false); setMessage("Sem conexão. Confira a internet e toque de novo."); return;
    } finally {
      if (turnstileSiteKey) { setChallenge(""); setChallengeAttempt(attempt => attempt + 1); }
    }
    setBusy(false);
    if (!result.ok || !result.upload_url) {
      if (result.error === "submission_expired") {
        submissionToken.current = null;
        try { sessionStorage.removeItem(storageKey); } catch { /* Continue without browser storage. */ }
      }
      const invalid = result.fields ?? (result.error === "invalid_cpf" ? ["cpf"] : []);
      setInvalidFields(invalid);
      const fields = invalid.map((key) => LABELS[key] ?? key).join(", ");
      setMessage(`${ERRORS[result.error ?? ""] ?? "Não foi possível enviar agora. Confira a internet e tente de novo, ou fale com a loja no WhatsApp abaixo."}${fields ? ` (${fields})` : ""}`);
      if (invalid.some((key) => OPTIONAL_FIELDS.has(key))) flushSync(() => setOptionalOpen(true));
      const firstField = formElement.elements.namedItem(invalid[0] ?? "");
      if (firstField instanceof HTMLElement) firstField.focus();
      return;
    }
    try { sessionStorage.removeItem(storageKey); } catch { /* The successful upload link is already visible. */ }
    setUploadUrl(result.upload_url);
  }

  if (uploadUrl) return <section className="capp-card capp-done">
    <CheckCircle2 size={40} />
    <h2 ref={confirmation} tabIndex={-1}>Ficha enviada para a {storeName}!</h2>
    <p className="capp-muted">{company ? "Envie o RG ou a CNH do representante, o comprovante de endereço, os extratos dos últimos três meses e o documento que comprova os poderes de representação." : "Agora as fotos dos documentos: RG ou CNH, comprovante de endereço e comprovante de renda (holerite ou extratos dos últimos 3 meses). Assim a análise fica mais rápida."}</p>
    <a className="capp-button" href={uploadUrl}><Camera size={18} /> Enviar fotos dos documentos</a>
    <p className="capp-muted">O link das fotos vale por 3 dias. Ele também pode chegar no seu WhatsApp. Se não chegar, envie as fotos agora por aqui.</p>
  </section>;

  return <form onSubmit={submit} className="capp-card capp-form" aria-busy={busy}>
    {allowCompanyBuyer && <>
      <label htmlFor="f-buyer-type">Tipo de comprador</label>
      <select id="f-buyer-type" name="buyer_type" value={buyerType} disabled={busy} onChange={event => setBuyerType(event.currentTarget.value)}>
        <option value="company">Empresa compradora</option><option value="individual">Pessoa física</option>
      </select>
      {company && <BuyerCompanyFields prefix="f-company" />}
    </>}
    <h2 className="capp-form-title">{company ? "Dados do representante" : "Seus dados"}</h2>
    <p className="capp-muted">{company ? "Informe o CPF e o contato de quem representa a empresa. A proposta de compra será feita no CNPJ informado." : "Leva cerca de um minuto. Depois você envia as fotos dos documentos."}</p>
    <label htmlFor="f-name">{company ? "Nome completo do representante" : "Nome completo"}</label>
    <input id="f-name" name="full_name" autoComplete="name" required minLength={5} maxLength={180} aria-invalid={invalidFields.includes("full_name") || undefined} />
    <label htmlFor="f-cpf">{company ? "CPF do representante" : "CPF"}</label>
    <input id="f-cpf" name="cpf" inputMode="numeric" value={cpf} onChange={(event) => { event.currentTarget.setCustomValidity(""); setCpfError(""); setCpf(maskCpf(event.target.value)); }}
      onBlur={(event) => { const error = customerFieldError("cpf", event.currentTarget.value); event.currentTarget.setCustomValidity(error); setCpfError(error); }}
      placeholder="000.000.000-00" required minLength={14} maxLength={14} aria-invalid={Boolean(cpfError) || invalidFields.includes("cpf") || undefined} aria-describedby={cpfError ? "public-cpf-error" : undefined} />
    {cpfError && <p id="public-cpf-error" className="field-error" role="alert">{cpfError}</p>}
    <div className="capp-form-row">
      <div><label htmlFor="f-birth">Nascimento</label><input id="f-birth" name="birth_date" type="date" autoComplete="bday" aria-invalid={invalidFields.includes("birth_date") || undefined} /></div>
      <div><label htmlFor="f-phone">Celular (WhatsApp)</label><input id="f-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="(11) 99999-9999" required aria-invalid={invalidFields.includes("phone") || undefined} onChange={(event) => { event.currentTarget.value = maskPhone(event.currentTarget.value); }} /></div>
    </div>
    <div className="capp-form-row">
      <div><label htmlFor="f-product">O que quer comprar</label><input id="f-product" name="product" maxLength={200} placeholder={allowCompanyBuyer ? "Ex.: 4 pneus 205/55 R16" : "Ex.: óculos de grau"} /></div>
      <div><label htmlFor="f-amount">Valor aproximado (R$)</label><input id="f-amount" name="amount" inputMode="decimal" placeholder="1.200,00" aria-invalid={invalidFields.includes("amount") || undefined} /></div>
    </div>

    {/* Everything optional waits here; the store completes it with the customer when needed. A rejected field opens it. */}
    <details className="capp-form-more" open={optionalOpen} onToggle={(event) => setOptionalOpen(event.currentTarget.open)}>
    <summary className="disclosure-button">Adiantar endereço e renda (opcional)</summary>
    <label htmlFor="f-email">E-mail</label>
    <input id="f-email" name="email" type="email" autoComplete="email" onInvalid={() => flushSync(() => setOptionalOpen(true))} aria-invalid={invalidFields.includes("email") || undefined} />

    <h2 className="capp-form-title">{company ? "Endereço do representante" : "Endereço"}</h2>
    <div className="capp-form-row">
      <div><label htmlFor="f-cep">CEP</label><input id="f-cep" name="postal_code" inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" aria-invalid={invalidFields.includes("postal_code") || undefined} onChange={(event) => { event.currentTarget.value = maskCep(event.currentTarget.value); void fillAddressFromCep(event.currentTarget, { street: "address_line", neighborhood: "neighborhood", city: "city", state: "state" }); }} /></div>
      <div><label htmlFor="f-number">Número</label><input id="f-number" name="address_number" maxLength={30} /></div>
    </div>
    <label htmlFor="f-street">Rua</label>
    <input id="f-street" name="address_line" maxLength={180} autoComplete="address-line1" />
    <label htmlFor="f-complement">Complemento</label>
    <input id="f-complement" name="address_complement" maxLength={100} autoComplete="address-line2" />
    <label htmlFor="f-neighborhood">Bairro</label>
    <input id="f-neighborhood" name="neighborhood" maxLength={100} />
    <div className="capp-form-row">
      <div><label htmlFor="f-city">Cidade</label><input id="f-city" name="city" maxLength={100} autoComplete="address-level2" /></div>
      <div><label htmlFor="f-state">UF</label><select id="f-state" name="state" autoComplete="address-level1" defaultValue="" aria-invalid={invalidFields.includes("state") || undefined}><option value="">Selecione</option>{UFS.map((uf) => <option key={uf}>{uf}</option>)}</select></div>
    </div>

    {!company && <h2 className="capp-form-title">Renda</h2>}
    {!company && <div className="capp-form-row">
      <div><label htmlFor="f-job">Profissão</label><input id="f-job" name="occupation" maxLength={120} /></div>
      <div><label htmlFor="f-income">Renda mensal (R$)</label><input id="f-income" name="monthly_income" inputMode="decimal" placeholder="2.500,00" aria-invalid={invalidFields.includes("monthly_income") || undefined} /></div>
    </div>}
    <label htmlFor="f-visit">Quando prefere ir à loja?</label>
    <select id="f-visit" name="preferred_visit" defaultValue=""><option value="">Tanto faz</option><option>Hoje</option><option>Amanhã</option><option>Esta semana, de manhã</option><option>Esta semana, à tarde</option><option>No fim de semana</option><option>Prefiro que a loja me chame</option></select>
    </details>
    <label className="capp-check"><input type="checkbox" name="consent" value="yes" required /> {company ? `Autorizo a ${storeName} e a CredCompras a usar estes dados para analisar a proposta de crédito da empresa que represento.` : `Autorizo a ${storeName} e a CredCompras a usar estes dados para analisar meu crédito.`}</label>
    {turnstileSiteKey && <TurnstileChallenge key={challengeAttempt} siteKey={turnstileSiteKey} action="ficha" onToken={setChallenge} />}
    {message && <p className="capp-toast is-bad" role="alert">{message}</p>}
    <button className="capp-button" type="submit" disabled={busy}>{busy ? <><LoaderCircle size={18} className="spin" aria-hidden /> Enviando…</> : "Enviar ficha"}</button>
  </form>;
}
