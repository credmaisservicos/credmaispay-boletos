"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { submitFieldForm, submitQueuedFieldForm, type FieldFormState } from "@/app/actions/field";
import { FieldQueueConflictError, fieldQueueValues, listFieldQueue, openFieldQueueEntry, removeFieldQueueEntry, saveFieldQueueEntry } from "@/lib/field-queue.mjs";
import { fillAddressFromCep } from "@/lib/ui/cep";
import { maskCpf } from "@/lib/ui/masks";
import { FieldBuyerCompany, type FieldBuyerType } from "../buyer-company-form";

const ERRORS: Record<string, string> = {
  full_name: "Escreva o nome completo (nome e sobrenome).", cpf: "Confira o CPF.", phone: "Confira o celular com DDD.", email: "Confira o e-mail.",
  birth_date: "Confira a data de nascimento.", invalid_postal_code: "Informe um CEP com 8 dígitos.", monthly_income: "Confira a renda: use só números, como 2.500,00.", amount: "Confira o valor da compra: use só números, como 1.200,00.", store: "Escolha a loja.", consent: "O cliente precisa autorizar o uso dos dados.",
  invalid_cpf: "CPF inválido. Confira os números com o cliente.", store_not_found: "Loja não encontrada ou inativa. Escolha outra.", too_many: "Muitas fichas seguidas. Espere alguns minutos e toque em enviar de novo.",
  buyer_type: "Confira o tipo de comprador.", buyer_cnpj: "Informe um CNPJ válido da empresa compradora.",
  buyer_legal_name: "Informe a razão social da empresa compradora.", buyer_address: "Informe o endereço completo da empresa compradora.",
  invalid_buyer_company: "A ficha para empresa está disponível em lojas de pneus. Confira a loja e os dados da empresa.",
  submission_expired: "A sessão de envio expirou.", submission_conflict: "O identificador pertence a outra ficha enviada.", submission_token: "O identificador do envio é inválido.",
  envio: "Não foi possível confirmar o envio. Confira as fichas enviadas no painel antes de tentar novamente.",
  sessao: "Entre novamente com a conta que salvou esta ficha.",
  fila_cheia: "A fila deste navegador está cheia. Envie uma ficha pendente antes de salvar outra.",
  fila_indisponivel: "Não foi possível salvar a ficha neste navegador. Mantenha a página aberta e tente após reconectar.",
  fila_conflito: "O identificador deste formulário já está vinculado a uma ficha pendente. Os dados preenchidos continuam aqui.",
};
/** Step that holds the field each error code talks about, so a returned error opens the right step. */
const ERROR_STEP: Record<string, number> = {
  store: 0, store_not_found: 0, invalid_buyer_company: 0,
  buyer_type: 1, buyer_cnpj: 1, buyer_legal_name: 1, buyer_address: 1,
  full_name: 1, cpf: 1, invalid_cpf: 1, phone: 1, email: 1, birth_date: 1,
  invalid_postal_code: 2, monthly_income: 2, amount: 2, consent: 3,
};
const STEPS = ["Loja", "Cliente", "Compra", "Revisão"];
const CORRECTABLE = new Set([
  "full_name", "cpf", "phone", "email", "birth_date", "invalid_postal_code", "monthly_income", "amount", "store", "consent",
  "invalid_cpf", "store_not_found", "buyer_type", "buyer_cnpj", "buyer_legal_name", "buyer_address", "invalid_buyer_company",
]);
const TERMINAL_SUBMISSION = new Set(["submission_expired", "submission_conflict", "submission_token"]);
const newSubmissionToken = () => btoa(Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => String.fromCharCode(byte)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

type Store = { slug: string; name: string; city: string | null; state: string | null; segment?: string | null };
type QueuedEntry = ReturnType<typeof listFieldQueue>[number];
type IntakeState = FieldFormState & { queued?: string };
type QueueFeedback = { id: string; code: string; values?: Record<string, string> };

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

export function FieldForm({ stores, agentId, queueKey }: { stores: Store[]; agentId: string; queueKey?: string | null }) {
  const router = useRouter();
  const [entries, setEntries] = useState<QueuedEntry[]>([]);
  const [feedback, setFeedback] = useState<QueueFeedback | null>(null);
  const [receipts, setReceipts] = useState<string[]>([]);
  const [hasDraft, setHasDraft] = useState(false);
  const [sending, setSending] = useState(false);
  const queueLock = useRef(false);
  const [editing, setEditing] = useState<QueueFeedback | null>(null);
  const [localAction, setLocalAction] = useState<IntakeState | null>(null);
  const storageKey = `credmaispay:field-ficha:${agentId}`;
  const submissionToken = useRef("");
  const submissionInput = useRef<HTMLInputElement>(null);
  const renewSubmissionToken = useCallback(() => {
    const token = newSubmissionToken();
    submissionToken.current = token;
    if (submissionInput.current) submissionInput.current.value = token;
    try { sessionStorage.setItem(storageKey, token); } catch { /* Continue with an in-memory token. */ }
  }, [storageKey]);
  const refreshQueue = () => {
    try { setEntries(listFieldQueue(window.localStorage, agentId)); }
    catch { /* Storage can be blocked independently of network access. */ }
  };
  useEffect(() => {
    if (!queueKey) return;
    const refresh = () => {
      try { setEntries(listFieldQueue(window.localStorage, agentId)); }
      catch { /* Keep online intake available. */ }
    };
    const timer = window.setTimeout(refresh, 0);
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [agentId, queueKey]);
  const clearEntry = (id: string) => {
    try { removeFieldQueueEntry(window.localStorage, agentId, id); } catch { /* A retry retains the same submission identifier. */ }
    refreshQueue();
  };
  const openReceipt = (reference: string) => router.replace(`/rua/nova?referencia=${reference}`);
  const [serverState, action, pending] = useActionState<IntakeState, FormData>(queueKey ? async (_previous, data) => {
    if (queueLock.current) return _previous;
    queueLock.current = true;
    try {
      const values = fieldQueueValues(data);
      let saved: string | null = null;
      let storageFailed = false;
      try { saved = await saveFieldQueueEntry(window.localStorage, agentId, queueKey, data, { replace: Boolean(editing) }); }
      catch (error) {
        if (error instanceof FieldQueueConflictError) return { error: "fila_conflito", values };
        storageFailed = true;
      }
      if (saved) {
        // After a reload a new ficha gets a new identifier, even if this request was interrupted.
        try { if (sessionStorage.getItem(storageKey) === values.submission_token) sessionStorage.removeItem(storageKey); }
        catch { /* A queued retry still uses the original payload and identifier. */ }
        refreshQueue();
      }
      const keepQueued = () => {
        renewSubmissionToken();
        setEditing(null);
        setHasDraft(false);
        setLocalAction(null);
        return { queued: saved! };
      };
      if (!navigator.onLine) {
        if (saved) return keepQueued();
        return { error: storageFailed ? "fila_indisponivel" : "fila_cheia", values };
      }
      try {
        const queuedData = saved ? await openFieldQueueEntry(window.localStorage, agentId, queueKey, saved) : data;
        const result = await submitQueuedFieldForm(agentId, queuedData);
        if (result.receipt) {
          if (saved) clearEntry(saved);
          openReceipt(result.receipt);
          return {};
        }
        if (saved && !TERMINAL_SUBMISSION.has(result.error ?? "") && result.error !== "sessao" && !CORRECTABLE.has(result.error ?? "")) return keepQueued();
        if (saved && !editing && CORRECTABLE.has(result.error ?? "")) clearEntry(saved);
        return result.error === "sessao" ? { ...result, values } : result;
      } catch {
        if (saved) return keepQueued();
        return { error: "envio", values };
      }
    } finally { queueLock.current = false; }
  } : submitFieldForm, {});
  const [lastServerState, setLastServerState] = useState(serverState);
  if (lastServerState !== serverState) {
    setLastServerState(serverState);
    setLocalAction(null);
  }
  const state = localAction ?? serverState;
  const v = state.values ?? {};
  const errorCode = state.error && Object.hasOwn(ERRORS, state.error) ? state.error : "envio";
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
  if (answer !== state) {
    setAnswer(state);
    setStep(state.error ? ERROR_STEP[errorCode] ?? 3 : 0);
    setStoreSlug(v.store ?? "");
    setBuyerType(v.buyer_type === "company" ? "company" : "individual");
    setCpf(v.cpf ? maskCpf(v.cpf) : "");
    setReview(summarize((name) => v[name] ?? "", stores));
  }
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
    if (queueKey || !state.error || !TERMINAL_SUBMISSION.has(state.error)) return;
    renewSubmissionToken();
  }, [queueKey, state.error, renewSubmissionToken]);
  const sendEntry = async (id: string) => {
    if (!queueKey || queueLock.current) return;
    if (!navigator.onLine) { setFeedback({ id, code: "offline" }); return; }
    queueLock.current = true;
    setSending(true);
    setFeedback(null);
    try {
      let data: FormData;
      try { data = await openFieldQueueEntry(window.localStorage, agentId, queueKey, id); }
      catch { setFeedback({ id, code: "leitura" }); return; }
      const result = await submitQueuedFieldForm(agentId, data);
      const receipt = result.receipt;
      if (receipt) {
        clearEntry(id);
        setReceipts(current => current.includes(receipt) ? current : [...current, receipt]);
        return;
      }
      const code = result.error ?? "envio";
      setFeedback({ id, code, ...(CORRECTABLE.has(code) || TERMINAL_SUBMISSION.has(code) ? { values: result.values } : {}) });
    } catch { setFeedback({ id, code: "envio" }); }
    finally { queueLock.current = false; setSending(false); }
  };
  const editEntry = (entry: QueueFeedback) => {
    if (hasDraft || !entry.values?.submission_token) return;
    setEditing(entry);
    setLocalAction({ error: entry.code, values: entry.values });
    submissionToken.current = entry.values.submission_token;
    setFeedback(null);
  };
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
    {queueKey && (errorCode === "fila_conflito" || TERMINAL_SUBMISSION.has(errorCode)) && <>
      <a className="capp-button is-secondary" href="/rua" target="_blank" rel="noreferrer">Conferir fichas enviadas em nova aba</a>
      <button type="button" className="ob-btn" onClick={() => {
        if (!window.confirm("Use outro identificador somente depois de conferir que a ficha ainda precisa ser enviada.")) return;
        renewSubmissionToken();
        setEditing(null);
        setLocalAction({ values: v });
      }}>Usar novo identificador</button>
    </>}
  </> : null;
  // Remount on each answer so the inputs show the values sent back with the error.
  return <>
  {queueKey && (entries.length > 0 || receipts.length > 0) && <section className="ob-card rua-wizard" aria-labelledby="rua-local-queue">
    <h2 id="rua-local-queue">Fila de fichas neste navegador</h2>
    {entries.length > 0 && <p className="capp-muted">Cada cópia fica neste navegador por até 48 horas.</p>}
    {entries.some(entry => entry.id === state.queued) && <p role="status">Ficha guardada por até 48 horas. Abra esta página com conexão para fazer o envio.</p>}
    {receipts.length > 0 && <ul aria-label="Fichas enviadas nesta página" aria-live="polite" className="is-list">
      {receipts.map(reference => <li key={reference}>Ficha enviada. <a href={`/rua/nova?referencia=${reference}`} target="_blank" rel="noreferrer">Ver confirmação {reference.slice(0, 8)} em nova aba</a>.</li>)}
    </ul>}
    {entries.length > 0 && <ul className="is-list">
      {entries.map((entry, index) => <li key={entry.id} className="action-item">
        <div><strong>Ficha pendente {index + 1}</strong><small>{new Date(entry.createdAt).toLocaleString("pt-BR")}</small></div>
        <div className="ob-acts">
          {editing?.id !== entry.id && <button type="button" className="ob-btn" disabled={sending || pending || editing !== null} onClick={() => void sendEntry(entry.id)}>Enviar</button>}
          <button type="button" className="ob-btn" disabled={sending || pending || editing !== null} onClick={() => {
            if (window.confirm("Remover a cópia local desta ficha? Se o envio ficou sem confirmação, consulte primeiro as fichas enviadas.")) {
              clearEntry(entry.id);
              if (feedback?.id === entry.id) setFeedback(null);
            }
          }}>Remover cópia</button>
        </div>
        {feedback && feedback.id === entry.id && <div>
          <p role="alert">{feedback.code === "offline" ? "Aguarde a conexão para enviar."
            : feedback.code === "leitura" ? "Não foi possível abrir a cópia local desta ficha."
            : Object.hasOwn(ERRORS, feedback.code) ? ERRORS[feedback.code] : ERRORS.envio}</p>
          {TERMINAL_SUBMISSION.has(feedback.code) && <a href="/rua" target="_blank" rel="noreferrer">Conferir fichas enviadas em nova aba</a>}
          {feedback.values && <button type="button" className="ob-btn" disabled={sending || pending || hasDraft} onClick={() => editEntry(feedback)}>Corrigir ficha</button>}
          {feedback.values && hasDraft && <p>Conclua a ficha no formulário para corrigir esta pendência.</p>}
        </div>}
      </li>)}
    </ul>}
    {editing && <button type="button" className="ob-btn" disabled={sending || pending} onClick={() => {
      renewSubmissionToken();
      setEditing(null);
      setHasDraft(false);
      setLocalAction({});
    }}>Cancelar edição</button>}
  </section>}
  <form key={JSON.stringify(v) + (state.queued ?? "")} action={action} onSubmit={ensureSubmissionToken} onChange={() => setHasDraft(true)} className="ob-card rua-wizard">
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
        <div><label htmlFor="f-cep">CEP (preenche o endereço)</label><input id="f-cep" name="postal_code" inputMode="numeric" maxLength={9} defaultValue={v.postal_code} aria-invalid={state.error === "invalid_postal_code" || undefined}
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
      {step < 3 ? <button type="button" className="ob-btn is-dark" onClick={(event) => { event.preventDefault(); go(event.currentTarget.form, step + 1); }}>Continuar</button>
        : <button className="ob-btn is-dark" type="submit" disabled={pending || sending}>{pending && <LoaderCircle size={18} className="spin" aria-hidden />} Enviar ficha para a loja</button>}
    </div>
  </form>
  </>;
}
