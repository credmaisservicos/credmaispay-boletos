"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { submitFieldForm, type FieldFormState } from "@/app/actions/field";
import { fillAddressFromCep } from "@/lib/ui/cep";
import { maskCpf } from "@/lib/ui/masks";
import { FieldBuyerCompany, type FieldBuyerType } from "../buyer-company-form";

const ERRORS: Record<string, string> = {
  full_name: "Escreva o nome completo (nome e sobrenome).", cpf: "Confira o CPF.", phone: "Confira o celular com DDD.", email: "Confira o e-mail.",
  birth_date: "Confira a data de nascimento.", monthly_income: "Confira a renda: use só números, como 2.500,00.", amount: "Confira o valor da compra: use só números, como 1.200,00.", store: "Escolha a loja.", consent: "O cliente precisa autorizar o uso dos dados.",
  invalid_cpf: "CPF inválido. Confira os números com o cliente.", store_not_found: "Loja não encontrada ou inativa. Escolha outra.", too_many: "Muitas fichas seguidas. Espere alguns minutos e toque em enviar de novo.",
  buyer_type: "Confira o tipo de comprador.", buyer_cnpj: "Informe um CNPJ válido da empresa compradora.",
  buyer_legal_name: "Informe a razão social da empresa compradora.", buyer_address: "Informe o endereço completo da empresa compradora.",
  invalid_buyer_company: "A ficha para empresa está disponível em lojas de pneus. Confira a loja e os dados da empresa.",
  submission_expired: "O envio expirou. Revise a ficha e envie novamente para gerar um novo link.", submission_conflict: "Este envio pertence a outra ficha. Revise e envie novamente.", submission_token: "Não foi possível validar o envio. Tente novamente.",
  envio: "Não foi possível confirmar o envio. Confira as fichas enviadas no painel antes de tentar novamente.",
};
/** Step that holds the field each error code talks about, so a returned error opens the right step. */
const ERROR_STEP: Record<string, number> = {
  store: 0, store_not_found: 0, invalid_buyer_company: 0,
  buyer_type: 1, buyer_cnpj: 1, buyer_legal_name: 1, buyer_address: 1,
  full_name: 1, cpf: 1, invalid_cpf: 1, phone: 1, email: 1, birth_date: 1,
  monthly_income: 2, amount: 2, consent: 3,
};
const STEPS = ["Loja", "Cliente", "Compra", "Revisão"];
const newSubmissionToken = () => btoa(Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => String.fromCharCode(byte)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

type Store = { slug: string; name: string; city: string | null; state: string | null; segment?: string | null };

/** Summary shown before sending; `get` reads a field by name (typed values after an error, the form while typing). */
const summarize = (get: (name: string) => string, stores: Store[]) => {
  const text = (name: string) => get(name).trim();
  const company = text("buyer_type") === "company";
  return {
    Loja: stores.find((item) => item.slug === text("store"))?.name ?? "",
    ...(company ? { Empresa: text("buyer_legal_name"), CNPJ: text("buyer_cnpj"), "Endereço da empresa": text("buyer_address") } : {}),
    [company ? "Representante" : "Cliente"]: text("full_name"),
    CPF: text("cpf"), Celular: text("phone"),
    Compra: [text("product"), text("amount") && `R$ ${text("amount")}`].filter(Boolean).join(" · "),
  };
};

/** Credit form filled by the street seller with the customer, in four short steps. On error the typed values stay. */
export function ClearFieldSubmissionToken({ agentId, token }: { agentId: string; token: string }) {
  useEffect(() => {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return;
    try {
      const key = `credmaispay:field-ficha:${agentId}`;
      if (sessionStorage.getItem(key) === token) sessionStorage.removeItem(key);
    } catch { /* The form already succeeded; storage is optional. */ }
  }, [agentId, token]);
  return null;
}

export function FieldForm({ stores, agentId }: { stores: Store[]; agentId: string }) {
  const [state, action, pending] = useActionState<FieldFormState, FormData>(submitFieldForm, {});
  const v = state.values ?? {};
  const errorCode = state.error && Object.hasOwn(ERRORS, state.error) ? state.error : "envio";
  const storageKey = `credmaispay:field-ficha:${agentId}`;
  const submissionToken = useRef("");
  const submissionInput = useRef<HTMLInputElement>(null);
  const [storeSlug, setStoreSlug] = useState(v.store ?? "");
  const [buyerType, setBuyerType] = useState<FieldBuyerType>(v.buyer_type === "company" ? "company" : "individual");
  const allowCompany = stores.find(store => store.slug === storeSlug)?.segment === "pneus";
  const company = allowCompany && buyerType === "company";
  const [cpf, setCpf] = useState(v.cpf ?? "");
  const [step, setStep] = useState(0);
  const stepHeading = useRef<HTMLLegendElement>(null);
  const previousStep = useRef(step);
  useEffect(() => {
    if (previousStep.current === step) return;
    previousStep.current = step;
    stepHeading.current?.focus({ preventScroll: true });
  }, [step]);
  const [review, setReview] = useState(summarize((name) => v[name] ?? "", stores));
  // A new answer from the server reopens the step that holds the problem (state derived during render, no effect).
  const [answer, setAnswer] = useState(state);
  if (answer !== state) { setAnswer(state); setStep(state.error ? ERROR_STEP[errorCode] ?? 3 : 0); setReview(summarize((name) => v[name] ?? "", stores)); }
  useEffect(() => {
    let token = "";
    try { token = sessionStorage.getItem(storageKey) ?? ""; } catch { /* Continue with an in-memory token. */ }
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      token = newSubmissionToken();
      try { sessionStorage.setItem(storageKey, token); } catch { /* The in-memory token still protects retries on this page. */ }
    }
    submissionToken.current = token;
    if (submissionInput.current) submissionInput.current.value = token;
  }, [storageKey]);
  useEffect(() => {
    if (!state.error || !["submission_expired", "submission_conflict", "submission_token"].includes(state.error)) return;
    const token = newSubmissionToken();
    submissionToken.current = token;
    if (submissionInput.current) submissionInput.current.value = token;
    try { sessionStorage.setItem(storageKey, token); } catch { /* Continue with an in-memory token. */ }
  }, [state.error, storageKey]);
  const ensureSubmissionToken = () => {
    let token = submissionToken.current;
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      try { token = sessionStorage.getItem(storageKey) ?? ""; } catch { /* Continue with an in-memory token. */ }
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) token = newSubmissionToken();
      submissionToken.current = token;
      try { sessionStorage.setItem(storageKey, token); } catch { /* The in-memory token still protects retries on this page. */ }
    }
    if (submissionInput.current) submissionInput.current.value = token;
  };
  // Validate only the fields of the current step; the others are hidden and were checked when the person moved on.
  const go = (form: HTMLFormElement | null, next: number) => {
    if (!form) return;
    if (next > step) for (const field of form.querySelectorAll<HTMLInputElement | HTMLSelectElement>(`fieldset[data-step="${step}"] :is(input, select)`)) if (!field.reportValidity()) return;
    if (next === 3) { const data = new FormData(form); setReview(summarize((name) => String(data.get(name) ?? ""), stores)); }
    setStep(next);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    form.scrollIntoView({ block: "start", behavior: reduceMotion ? "auto" : "smooth" });
  };
  const error = state.error ? <>
    <p className="capp-toast is-bad" role="alert">{ERRORS[errorCode]}</p>
    {/* Full navigation avoids a cached panel after an unconfirmed submission. */}
    {errorCode === "envio" && <a className="capp-button is-secondary" href="/rua">Ver fichas enviadas</a>}
  </> : null;
  // Remount on each answer so the inputs show the values sent back with the error.
  return <form key={JSON.stringify(v)} action={action} onSubmit={ensureSubmissionToken} className="ob-card rua-wizard">
    <input ref={submissionInput} type="hidden" name="submission_token" defaultValue="" />
    <ol className="rua-steps" aria-label="Etapas da ficha">{STEPS.map((label, index) => <li key={label} aria-current={index === step ? "step" : undefined} className={index < step ? "is-done" : undefined}><b aria-hidden>{index + 1}</b>{label}<span className="sr-only">{index < step ? " (concluída)" : index === step ? " (etapa atual)" : ""}</span></li>)}</ol>
    <p className="capp-muted">{company ? "Informe os dados da empresa, o nome, o CPF e o celular do representante. Confirme a autorização dele antes do envio." : "Informe a loja, o nome, o CPF e o celular do cliente. Confirme a autorização dele antes do envio."}</p>

    <fieldset data-step="0" hidden={step !== 0}>
      <legend ref={step === 0 ? stepHeading : undefined} tabIndex={-1}>Loja parceira</legend>
      <label htmlFor="f-store">Onde o cliente vai comprar</label>
      <select id="f-store" name="store" required value={storeSlug} onChange={event => {
        const slug = event.currentTarget.value;
        const nextAllowsCompany = stores.find(store => store.slug === slug)?.segment === "pneus";
        if (nextAllowsCompany !== allowCompany) setBuyerType(nextAllowsCompany ? "company" : "individual");
        setStoreSlug(slug);
      }}><option value="" disabled>Escolha a loja</option>
        {stores.map((store) => <option key={store.slug} value={store.slug}>{store.name}{store.city ? ` · ${store.city}${store.state ? `/${store.state}` : ""}` : ""}</option>)}</select>
    </fieldset>

    <fieldset data-step="1" hidden={step !== 1}>
      <legend ref={step === 1 ? stepHeading : undefined} tabIndex={-1}>{company ? "Empresa e representante" : "Dados do cliente"}</legend>
      {allowCompany && <FieldBuyerCompany prefix="f-company" type={buyerType} onChange={setBuyerType} values={v} />}
      <label htmlFor="f-name">{company ? "Nome completo do representante" : "Nome completo"}</label>
      <input id="f-name" name="full_name" autoComplete="off" required minLength={5} maxLength={180} pattern="\S+\s+\S.*" title="Nome e sobrenome" defaultValue={v.full_name} />
      <label htmlFor="f-cpf">{company ? "CPF do representante" : "CPF"}</label>
      <input id="f-cpf" name="cpf" inputMode="numeric" placeholder="000.000.000-00" required minLength={14} maxLength={14} value={cpf} onChange={(event) => setCpf(maskCpf(event.target.value))} />
      <div className="capp-form-row">
        <div><label htmlFor="f-phone">{company ? "Celular do representante (WhatsApp)" : "Celular (WhatsApp)"}</label><input id="f-phone" name="phone" type="tel" inputMode="tel" placeholder="(11) 99999-9999" required defaultValue={v.phone} /></div>
        <div><label htmlFor="f-birth">Nascimento (opcional)</label><input id="f-birth" name="birth_date" type="date" defaultValue={v.birth_date} /></div>
      </div>
      <label htmlFor="f-email">{company ? "E-mail do representante (opcional)" : "E-mail (opcional)"}</label>
      <input id="f-email" name="email" type="email" inputMode="email" defaultValue={v.email} />
    </fieldset>

    <fieldset data-step="2" hidden={step !== 2}>
      <legend ref={step === 2 ? stepHeading : undefined} tabIndex={-1}>{company ? "Endereço do representante e compra (opcional)" : "Endereço, renda e compra (opcional)"}</legend>
      <div className="capp-form-row">
        <div><label htmlFor="f-cep">CEP (preenche o endereço)</label><input id="f-cep" name="postal_code" inputMode="numeric" maxLength={9} defaultValue={v.postal_code}
          onChange={(event) => void fillAddressFromCep(event.currentTarget, { street: "address_line", neighborhood: "neighborhood", city: "city", state: "state" })} /></div>
        <div><label htmlFor="f-number">Número</label><input id="f-number" name="address_number" maxLength={30} defaultValue={v.address_number} /></div>
      </div>
      <label htmlFor="f-street">Rua</label>
      <input id="f-street" name="address_line" maxLength={180} defaultValue={v.address_line} />
      <label htmlFor="f-complement">Complemento</label>
      <input id="f-complement" name="address_complement" maxLength={100} defaultValue={v.address_complement} />
      <label htmlFor="f-neighborhood">Bairro</label>
      <input id="f-neighborhood" name="neighborhood" maxLength={100} defaultValue={v.neighborhood} />
      <div className="capp-form-row">
        <div><label htmlFor="f-city">Cidade</label><input id="f-city" name="city" maxLength={100} defaultValue={v.city} /></div>
        <div><label htmlFor="f-state">UF</label><input id="f-state" name="state" maxLength={2} placeholder="SP" defaultValue={v.state} /></div>
      </div>
      {!company && <div className="capp-form-row">
        <div><label htmlFor="f-job">Profissão</label><input id="f-job" name="occupation" maxLength={120} defaultValue={v.occupation} /></div>
        <div><label htmlFor="f-income">Renda mensal (R$)</label><input id="f-income" name="monthly_income" inputMode="decimal" placeholder="2.500,00" defaultValue={v.monthly_income} /></div>
      </div>}
      <div className="capp-form-row">
        <div><label htmlFor="f-product">O que quer comprar</label><input id="f-product" name="product" maxLength={200} defaultValue={v.product} /></div>
        <div><label htmlFor="f-amount">Valor aproximado (R$)</label><input id="f-amount" name="amount" inputMode="decimal" placeholder="1.200,00" defaultValue={v.amount} /></div>
      </div>
    </fieldset>

    <fieldset data-step="3" hidden={step !== 3}>
      <legend ref={step === 3 ? stepHeading : undefined} tabIndex={-1}>Revisar e enviar</legend>
      <dl className="rua-summary">{Object.entries(review).filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <label className="capp-check"><input type="checkbox" name="consent" value="yes" required defaultChecked={v.consent === "yes"} /> {company ? "O representante autorizou a loja e a CredMaisPay a usar estes dados para analisar o crédito da empresa." : "O cliente autorizou a loja e a CredMaisPay a usar estes dados para analisar o crédito."}</label>
    </fieldset>
    {error}

    <div className="rua-nav">
      {step > 0 && <button type="button" className="ob-btn" onClick={(event) => go(event.currentTarget.form, step - 1)}>Voltar</button>}
      {step < 3 ? <button type="button" className="ob-btn is-dark" onClick={(event) => go(event.currentTarget.form, step + 1)}>Continuar</button>
        : <button className="ob-btn is-dark" type="submit" disabled={pending}>{pending && <LoaderCircle size={18} className="spin" aria-hidden />} Enviar ficha para a loja</button>}
    </div>
  </form>;
}
