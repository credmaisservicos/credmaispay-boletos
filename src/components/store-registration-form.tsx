"use client";

import { useActionState, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from "react";
import { Building2, Landmark, MapPin, Phone, UserRound } from "lucide-react";
import { registerStore, updateStoreRegistration } from "@/app/actions/store-registration";
import { submitStoreSignup, submitStoreSignupPublic } from "@/app/actions/store-signup";
import { submitUnitSignup } from "@/app/actions/units";
import { OPERATOR_CREATE_STORE_SEGMENTS, PIX_KEY_TYPES, STORE_SEGMENTS, REGISTRATION_KEYS, validatePayoutPix, validateRegistration, type RegistrationField, type RegistrationKey, type RegistrationState, type RegistrationValues } from "@/lib/store/registration";
import { fillAddressFromCep, lookupCnpj, type CnpjInfo } from "@/lib/ui/cep";
import { maskCnpj, normalizeCnpj } from "@/lib/validation/cnpj";
import { maskCep, maskCpf, maskPhone } from "@/lib/ui/masks";

/** Self-service signup steps: each one validates only its own fields before moving on. */
type StepId = "loja" | "responsavel" | "contato" | "recebimento" | "documento" | "revisar";
const STEP_TITLES: Record<StepId, string> = { loja: "Sua loja", responsavel: "Responsável", contato: "Contato e endereço", recebimento: "Recebimento (opcional)", documento: "Cartão CNPJ", revisar: "Revisar e enviar" };
const STEP_FIELDS: Record<StepId, readonly string[]> = {
  loja: ["person_type", "cnpj", "owner_cpf", "name", "legal_name", "segment", "segment_other", "state_registration", "opening_date", "monthly_revenue"],
  responsavel: ["responsible_name", "responsible_cpf", "responsible_phone", "responsible_email"],
  contato: ["phone", "whatsapp", "email", "website", "postal_code", "address_line", "address_number", "address_complement", "neighborhood", "city", "state"],
  recebimento: ["payout_pix_key_type", "payout_pix_key"],
  documento: ["cnpj_card"],
  revisar: [],
};
const FORM_KEYS = [...REGISTRATION_KEYS, "payout_pix_key", "payout_pix_key_type"] as const;
const DRAFT_TTL = 24 * 3600_000;
// Only called from event handlers and timers, never while rendering.
const draftTime = () => Date.now();

/** Complete store registration (create or edit). Errors keep what was typed and point to each field. */
/** "signup" is the public form opened from an invite link (no internal identifier; the store accepts the terms). "unit" is the owner adding another unit: no new login, no e-mail field, no card upload. */
/** "prefill" (unit mode) is a starting suggestion only: typed values, a restored draft and a server answer all win over it, and the person is told to check it. */
export function StoreRegistrationForm({ mode, storeId, token, initial = {}, ownerEmail, prefill = {}, prefillFailed = false, signupSegment = "otica", signupSegmentOther = "", sharedPayout: inviteSharesPayout = false, matrixBranch, voltar }: { mode: "create" | "edit" | "signup" | "public" | "unit"; storeId?: string; token?: string; initial?: RegistrationValues; ownerEmail?: string; prefill?: RegistrationValues; prefillFailed?: boolean; signupSegment?: string; signupSegmentOther?: string; sharedPayout?: boolean; matrixBranch?: { name: string; pix: string }; voltar?: string }) {
  const [state, action, pending] = useActionState<RegistrationState, FormData>(mode === "create" ? registerStore : mode === "signup" ? submitStoreSignup : mode === "public" ? submitStoreSignupPublic : mode === "unit" ? submitUnitSignup : updateStoreRegistration, {});
  // Store fills its own registration (invite link, the public site or the owner's new unit): terms, no internal identifier.
  const selfService = mode === "signup" || mode === "public" || mode === "unit";
  const unit = mode === "unit";
  const sharedPayout = inviteSharesPayout || Boolean(matrixBranch);
  const values = { ...prefill, ...initial, ...(state.values ?? {}) };
  const prefilled = Object.values(prefill).some(Boolean);
  const [personType, setPersonType] = useState(values.person_type === "pf" ? "pf" : "pj");
  const segmentOptions = mode === "create" ? OPERATOR_CREATE_STORE_SEGMENTS : mode === "edit" ? Object.keys(STORE_SEGMENTS) : null;
  const [segment, setSegment] = useState(segmentOptions ? values.segment ?? (mode === "create" ? signupSegment : "") : signupSegment);
  const [company, setCompany] = useState<CnpjInfo | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [clientErrors, setClientErrors] = useState<RegistrationState["fieldErrors"]>({});
  const formRef = useRef<HTMLFormElement>(null);
  const steps: StepId[] = ["loja", "responsavel", "contato", ...(sharedPayout ? [] : ["recebimento" as const]), ...(personType === "pj" && !unit ? ["documento" as const] : []), "revisar"];
  const [stepId, setStepId] = useState<StepId>("loja");
  const stepIndex = Math.max(0, steps.indexOf(stepId));
  const [review, setReview] = useState<RegistrationValues>({});
  const [draftRestored, setDraftRestored] = useState(false);
  const [termsError, setTermsError] = useState(false);
  // The draft stays on this device only (no server copy before sending), never with the file or the terms.
  const draftKey = `cmp-store-signup-draft:${matrixBranch ? "matrix-branch" : mode}`;
  const stepOf = (key: string) => steps.find((id) => STEP_FIELDS[id].includes(key)) ?? "loja";
  const fieldId = (key: string) => key === "cnpj_card" ? "reg-cnpj-card" : `reg-${key}`;
  // First error in screen order, so focus lands on the top-most wrong field.
  const firstError = (errors: object) => steps.flatMap((id) => STEP_FIELDS[id]).find((key) => key in errors) ?? Object.keys(errors)[0];
  // Moving to another step puts the focus on "Passo N de M" (read by screen readers); Tab then reaches the first field.
  const stepLabel = useRef<HTMLParagraphElement>(null);
  const shownStep = useRef(stepId);
  useEffect(() => {
    if (shownStep.current === stepId) return;
    shownStep.current = stepId;
    stepLabel.current?.focus({ preventScroll: true });
  }, [stepId]);
  const focusLater = (key: string) => setTimeout(() => document.getElementById(fieldId(key))?.focus(), 0);

  function readValues(form: HTMLFormElement) {
    const formData = new FormData(form);
    return Object.fromEntries(FORM_KEYS.map((key) => {
      const value = formData.get(key);
      return [key, typeof value === "string" ? value : ""];
    })) as RegistrationValues;
  }
  function formErrors(form: HTMLFormElement, formValues: RegistrationValues) {
    const opticsOnly = mode === "public" || mode === "unit" || (mode === "signup" && signupSegment === "otica");
    const errors: Partial<Record<RegistrationField, string>> = { ...validateRegistration(formValues, mode === "create", opticsOnly).errors, ...(selfService && !sharedPayout ? validatePayoutPix(formValues).errors : {}) };
    if (selfService && !unit && !(formValues.responsible_email ?? "").trim()) {
      errors.responsible_email = "Informe o e-mail do responsável: ele recebe o acesso ao painel.";
    }
    const card = form.elements.namedItem("cnpj_card");
    if (selfService && !unit && personType === "pj" && card instanceof HTMLInputElement && !card.files?.length) errors.cnpj_card = "Anexe o cartão CNPJ.";
    return errors;
  }
  function goNext() {
    const form = formRef.current;
    if (!form) return;
    const formValues = readValues(form);
    const errors = Object.fromEntries(Object.entries(formErrors(form, formValues)).filter(([key]) => STEP_FIELDS[stepId].includes(key)));
    if (Object.keys(errors).length) { setClientErrors(errors); focusLater(firstError(errors)); return; }
    setClientErrors({});
    const next = steps[stepIndex + 1];
    if (next === "revisar") setReview(formValues);
    setStepId(next);
    window.scrollTo({ top: 0 });
  }
  function goBack() { setClientErrors({}); setStepId(steps[Math.max(0, stepIndex - 1)]); window.scrollTo({ top: 0 }); }
  function saveDraft() {
    if (!selfService || !formRef.current) return;
    try { localStorage.setItem(draftKey, JSON.stringify({ at: draftTime(), values: readValues(formRef.current) })); } catch { /* storage full or blocked */ }
  }
  function discardDraft() {
    try { localStorage.removeItem(draftKey); } catch { /* storage unavailable */ }
    formRef.current?.reset(); setPersonType("pj"); setSegment(""); setDraftRestored(false); setStepId("loja");
  }

  // Restore an unfinished signup typed on this device in the last 24 hours.
  useEffect(() => {
    const form = formRef.current;
    if (!selfService || !form || state.values || Object.keys(initial).length) return;
    // Read after mount (the server has no browser storage), in a callback so rendering stays pure.
    const timer = window.setTimeout(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(draftKey) ?? "null") as { at: number; values: RegistrationValues } | null;
        if (!saved) return;
        if (Date.now() - saved.at >= DRAFT_TTL) { localStorage.removeItem(draftKey); return; }
        for (const [key, value] of Object.entries(saved.values)) {
          // A draft with that field empty keeps the suggestion; anything typed in the draft wins over it.
          if (!value && prefill[key as keyof RegistrationValues]) continue;
          const element = form.elements.namedItem(key);
          if ((element instanceof HTMLInputElement && element.type !== "radio") || element instanceof HTMLSelectElement) element.value = value ?? "";
        }
        setPersonType(saved.values.person_type === "pf" ? "pf" : "pj");
        setSegment(saved.values.segment ?? "");
        setDraftRestored(true);
      } catch { /* storage unavailable or corrupt draft */ }
    }, 0);
    return () => window.clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- restore once, on mount
  }, []);

  // A server error opens the step that holds the first wrong field (state adjusted during render, not in an effect).
  const [answered, setAnswered] = useState(state);
  if (answered !== state) {
    setAnswered(state);
    if (selfService && state.fieldErrors && Object.keys(state.fieldErrors).length) setStepId(stepOf(firstError(state.fieldErrors)));
  }
  useEffect(() => {
    if (selfService && state.fieldErrors && Object.keys(state.fieldErrors).length) focusLater(firstError(state.fieldErrors));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- focus once per server answer
  }, [state]);

  function validateBeforeSubmit(event: FormEvent<HTMLFormElement>) {
    const formValues = readValues(event.currentTarget);
    const errors = formErrors(event.currentTarget, formValues);
    if (Object.keys(errors).length) {
      event.preventDefault();
      setClientErrors(errors);
      const first = firstError(errors);
      if (selfService) setStepId(stepOf(first));
      focusLater(first);
      return;
    }
    setClientErrors({});
    // The server would refuse without the terms and the CNPJ card would have to be chosen again.
    const terms = event.currentTarget.elements.namedItem("terms");
    if (selfService && terms instanceof HTMLInputElement && !terms.checked) {
      event.preventDefault();
      setTermsError(true);
      terms.focus();
      return;
    }
    if (selfService) try { localStorage.removeItem(draftKey); } catch { /* storage unavailable */ }
  }
  // Enter in a field moves to the next step instead of sending an unfinished signup.
  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (!selfService || stepId === "revisar" || event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    goNext();
  }
  // CNPJ typed: check the Receita registry (BrasilAPI) and fill the empty fields with the public data.
  async function onCnpj(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    input.value = maskCnpj(input.value);
    const digits = normalizeCnpj(input.value);
    if (digits.length !== 14 || input.dataset.lookup === digits) return;
    input.dataset.lookup = digits;
    setLookingUp(true);
    const info = await lookupCnpj(digits);
    setLookingUp(false);
    setCompany(info);
    const form = input.form;
    if (!info || !form) return;
    const set = (name: string, value: string) => { const field = form.elements.namedItem(name); if (field instanceof HTMLInputElement && !field.value.trim() && value) field.value = value; };
    set("legal_name", info.legalName); set("name", info.tradeName); set("opening_date", info.openingDate);
    set("phone", info.phone ? maskPhone(info.phone) : ""); set("email", info.email); set("postal_code", info.postalCode ? maskCep(info.postalCode) : "");
    set("address_line", info.street); set("address_number", info.number); set("address_complement", info.complement);
    set("neighborhood", info.neighborhood); set("city", info.city); set("state", info.state);
  }
  const error = (key: RegistrationKey) => state.fieldErrors?.[key] ?? clientErrors?.[key];
  const pixError = (key: "payout_pix_key" | "payout_pix_key_type") => state.fieldErrors?.[key] ?? clientErrors?.[key];
  const mask = (fn: (value: string) => string) => (event: ChangeEvent<HTMLInputElement>) => { event.currentTarget.value = fn(event.currentTarget.value); };
  const field = (key: RegistrationKey, label: string, props: Record<string, unknown> = {}, format?: (value: string) => string) => <div className="form-field">
    <label htmlFor={`reg-${key}`}>{label}</label>
    <input id={`reg-${key}`} name={key} defaultValue={format ? format(values[key] ?? "") : values[key] ?? ""} {...props} aria-invalid={error(key) ? true : undefined} aria-describedby={error(key) ? `reg-${key}-error` : undefined} />
    {error(key) && <small id={`reg-${key}-error`} className="field-error">{error(key)}</small>}
  </div>;

  const hiddenUnless = (id: StepId) => selfService && stepId !== id;
  const segmentLabel = (key?: string) => key === "outro" ? review.segment_other || "Outro" : STORE_SEGMENTS[key ?? ""] ?? "—";
  const reviewRows: [string, string | undefined][] = [
    [personType === "pj" ? "CNPJ" : "CPF do titular", personType === "pj" ? review.cnpj : review.owner_cpf],
    ["Nome fantasia", review.name], [personType === "pj" ? "Razão social" : "Titular", review.legal_name], ["Tipo de loja", segmentLabel(review.segment)],
    ["Responsável", [review.responsible_name, review.responsible_cpf].filter(Boolean).join(" · ")],
    ["Celular e e-mail do responsável", [review.responsible_phone, review.responsible_email].filter(Boolean).join(" · ")],
    ["Contato da loja", [review.phone, review.whatsapp && `WhatsApp ${review.whatsapp}`, review.email].filter(Boolean).join(" · ")],
    ["Endereço", [`${review.address_line ?? ""}, ${review.address_number ?? ""}`, review.address_complement, review.neighborhood, `${review.city ?? ""}/${(review.state ?? "").toUpperCase()}`, review.postal_code].filter(Boolean).join(" · ")],
    ["Chave Pix para repasses", sharedPayout ? "Mesma chave Pix da ótica principal" : review.payout_pix_key ? `${PIX_KEY_TYPES[review.payout_pix_key_type ?? ""] ?? ""} · ${review.payout_pix_key}` : "Não informada (combinar depois)"],
  ];

  return <form ref={formRef} action={action} onSubmit={validateBeforeSubmit} onInput={saveDraft} onKeyDown={onKeyDown} noValidate={selfService} className={`store-profile-form${selfService ? " signup-wizard" : ""}`} key={JSON.stringify(state.values ?? {})}>
    {unit && matrixBranch && <input type="hidden" name="matrix_branch" value="yes" />}
    {storeId && <input type="hidden" name="store_id" value={storeId} />}
    {mode === "edit" && voltar !== undefined && <input type="hidden" name="voltar" value={voltar} />}
    {token && <input type="hidden" name="token" value={token} />}
    {mode === "public" && <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}><label>Não preencha<input name="company_site" tabIndex={-1} autoComplete="off" /></label></div>}
    {selfService && <nav className="signup-steps" aria-label="Etapas do cadastro">
      <p ref={stepLabel} tabIndex={-1}>Passo {stepIndex + 1} de {steps.length} · <strong>{STEP_TITLES[stepId]}</strong></p>
      <ol>{steps.map((id, index) => <li key={id} className={index < stepIndex ? "is-done" : undefined} aria-current={id === stepId ? "step" : undefined}><span className="sr-only">{STEP_TITLES[id]}{index < stepIndex ? " (concluído)" : ""}</span></li>)}</ol>
    </nav>}
    {selfService && draftRestored && <p className="info-banner" role="status">Recuperamos o cadastro que você começou neste aparelho. <button type="button" className="row-subtle-link" onClick={discardDraft}>Começar do zero</button></p>}
    {state.message && <div className="form-error" role="alert">{state.message}</div>}

    <section className="detail-card" hidden={hiddenUnless("loja")}>
      <div className="form-panel-heading"><span className="form-step"><Building2 size={15} /></span><div><h2>Identificação</h2><p>Pessoa jurídica (CNPJ) ou autônomo/MEI sem CNPJ (CPF).</p></div></div>
      <fieldset className="weekday-picker mb-3"><legend>Tipo de cadastro</legend>
        <label><input type="radio" name="person_type" value="pj" checked={personType === "pj"} onChange={() => setPersonType("pj")} /> Pessoa jurídica (CNPJ)</label>
        <label><input type="radio" name="person_type" value="pf" checked={personType === "pf"} onChange={() => setPersonType("pf")} /> Pessoa física (CPF)</label>
      </fieldset>
      {personType === "pj" && company && <div className={company.active ? "info-banner" : "form-error"} role="status">Receita Federal: <strong>{company.legalName}</strong> · situação <strong>{company.status || "não informada"}</strong>{company.activity ? ` · ${company.activity}` : ""}. {company.active ? "Os campos vazios foram preenchidos com os dados públicos; confira." : "Empresa não está ativa: confirme antes de cadastrar."}</div>}
      {personType === "pj" && !company && !lookingUp && <p className="form-microcopy mb-2">Digite o CNPJ: o sistema consulta a Receita e preenche razão social, endereço e telefone.</p>}
      <div className="form-grid">
        {personType === "pj" ? field("cnpj", lookingUp ? "CNPJ (consultando a Receita…)" : "CNPJ", { required: true, autoCapitalize: "characters", placeholder: "00.000.000/0000-00", onChange: (event: ChangeEvent<HTMLInputElement>) => void onCnpj(event) }, maskCnpj) : field("owner_cpf", "CPF do titular", { required: true, inputMode: "numeric", placeholder: "000.000.000-00", onChange: mask(maskCpf) }, maskCpf)}
        {field("name", "Nome fantasia (como aparece para o cliente)", { required: true, maxLength: 120 })}
        {field("legal_name", personType === "pj" ? "Razão social" : "Nome completo do titular", { required: true, maxLength: 180 })}
        <div className="form-field"><label htmlFor="reg-segment">Tipo de loja</label>
          {segmentOptions ? <select id="reg-segment" name="segment" value={segment} onChange={(event) => setSegment(event.target.value)} required aria-invalid={error("segment") ? true : undefined} aria-describedby={error("segment") ? "reg-segment-error" : undefined}>{segmentOptions.map(key => <option key={key} value={key}>{STORE_SEGMENTS[key]}</option>)}</select> : <><input id="reg-segment" value={signupSegment === "outro" ? signupSegmentOther || "Comércio variado" : STORE_SEGMENTS[signupSegment] ?? "Ótica"} readOnly /><input type="hidden" name="segment" value={signupSegment} />{signupSegment === "outro" && <input type="hidden" name="segment_other" value={signupSegmentOther} />}</>}
          {error("segment") && <small id="reg-segment-error" className="field-error">{error("segment")}</small>}</div>
        {segment === "outro" && mode !== "signup" && field("segment_other", "Qual tipo?", { required: true, maxLength: 80 })}
        {personType === "pj" && field("state_registration", "Inscrição estadual (opcional)", { maxLength: 30 })}
        {field("opening_date", "Início das atividades (opcional)", { type: "date" })}
        {field("monthly_revenue", "Faturamento mensal aproximado (R$, opcional)", { inputMode: "decimal", placeholder: "Ex.: 50.000,00" })}
        {mode === "create" && field("slug", "Identificador interno (opcional)", { pattern: "[a-z0-9-]{2,120}", placeholder: "gerado pelo nome" })}
      </div>
    </section>

    <section className="detail-card" hidden={hiddenUnless("responsavel")}>
      <div className="form-panel-heading"><span className="form-step"><UserRound size={15} /></span><div><h2>Dono ou representante legal</h2><p>Informe os dados pessoais de quem responde pela loja junto à CredMaisPay.</p></div></div>
      {unit && prefilled && <p className="info-banner" role="status">Preenchemos o nome e o CPF com os dados do responsável da unidade em que você está. Confira e corrija se esta unidade tiver outro responsável. O e-mail é o da sua conta; endereço, telefone, CNPJ e conta de recebimento você informa para esta unidade, e os termos só valem depois do seu aceite.</p>}
      {unit && prefillFailed && <p className="info-banner" role="status">Não foi possível buscar os dados do responsável. Preencha os campos abaixo manualmente; o cadastro continua normal.</p>}
      <div className="form-grid">
        {field("responsible_name", "Nome completo do dono ou representante", { required: true, maxLength: 120 })}
        {field("responsible_cpf", personType === "pj" ? "CPF do dono ou representante" : "CPF (se diferente do titular)", { inputMode: "numeric", placeholder: "000.000.000-00", onChange: mask(maskCpf), required: personType === "pj" }, maskCpf)}
        {field("responsible_phone", "Celular com DDD", { required: true, type: "tel", placeholder: "(00) 00000-0000", onChange: mask(maskPhone) }, maskPhone)}
        {unit
          ? <div className="form-field"><label htmlFor="reg-responsible_email">E-mail (o seu acesso atual)</label><input id="reg-responsible_email" name="responsible_email" type="email" value={ownerEmail ?? ""} readOnly /><small>A nova unidade usa o seu login. Nenhum acesso novo é criado.</small></div>
          : field("responsible_email", selfService ? "E-mail (recebe o acesso ao painel)" : "E-mail", { type: "email", maxLength: 254, required: selfService })}
      </div>
    </section>

    {selfService && !unit && personType === "pj" && <section className="detail-card" hidden={hiddenUnless("documento")}>
      <div className="form-panel-heading"><span className="form-step"><Building2 size={15} /></span><div><h2>Cartão CNPJ</h2><p>Anexe o comprovante para conferência pela CredMaisPay. Para cadastrar o Pix no CPF do titular do MEI, inclua o CCMEI no mesmo PDF. O arquivo fica privado.</p></div></div>
      <div className="form-field"><label htmlFor="reg-cnpj-card">Foto ou PDF do cartão CNPJ</label>
        <input id="reg-cnpj-card" name="cnpj_card" type="file" accept="image/jpeg,image/png,application/pdf" required aria-invalid={state.fieldErrors?.cnpj_card || clientErrors?.cnpj_card ? true : undefined} aria-describedby={state.fieldErrors?.cnpj_card || clientErrors?.cnpj_card ? "reg-cnpj-card-error" : undefined} />
        {(state.fieldErrors?.cnpj_card || clientErrors?.cnpj_card) && <small id="reg-cnpj-card-error" className="field-error">{state.fieldErrors?.cnpj_card ?? clientErrors?.cnpj_card}</small>}
        <small>JPG, PNG ou PDF · até 5 MB</small>
      </div>
    </section>}

    <section className="detail-card" hidden={hiddenUnless("contato")}>
      <div className="form-panel-heading"><span className="form-step"><Phone size={15} /></span><div><h2>Contato da loja</h2><p>Aparece no carnê e é usado pela CredMaisPay.</p></div></div>
      <div className="form-grid">
        {field("phone", "Telefone", { required: true, type: "tel", placeholder: "(00) 0000-0000", onChange: mask(maskPhone) }, maskPhone)}
        {field("whatsapp", "WhatsApp (opcional)", { type: "tel", placeholder: "(00) 00000-0000", onChange: mask(maskPhone) }, maskPhone)}
        {field("email", "E-mail", { required: true, type: "email", maxLength: 254 })}
        {field("website", "Site ou Instagram (opcional)", { maxLength: 160, placeholder: "@loja ou https://" })}
      </div>
    </section>

    <section className="detail-card" hidden={hiddenUnless("contato")}>
      <div className="form-panel-heading"><span className="form-step"><MapPin size={15} /></span><div><h2>Endereço</h2><p>Digite o CEP para preencher o resto.</p></div></div>
      <div className="form-grid-address">
        {field("postal_code", "CEP", { required: true, inputMode: "numeric", placeholder: "00000-000", onChange: (event: ChangeEvent<HTMLInputElement>) => { event.currentTarget.value = maskCep(event.currentTarget.value); void fillAddressFromCep(event.currentTarget, { street: "address_line", neighborhood: "neighborhood", city: "city", state: "state" }); } }, maskCep)}
        {field("address_line", "Rua ou avenida", { required: true, maxLength: 180 })}
        {field("address_number", "Número", { required: true, maxLength: 30 })}
        {field("address_complement", "Complemento", { maxLength: 100 })}
        {field("neighborhood", "Bairro", { required: true, maxLength: 100 })}
        {field("city", "Cidade", { required: true, maxLength: 100 })}
        {field("state", "UF", { required: true, maxLength: 2, placeholder: "SP" })}
      </div>
    </section>
    {selfService && !sharedPayout && <section className="detail-card" hidden={hiddenUnless("recebimento")}>
      <div className="form-panel-heading"><span className="form-step"><Landmark size={15} /></span><div><h2>Onde a loja recebe as antecipações</h2><p>Prefira a chave CNPJ da loja ou o CPF do titular, se for pessoa física ou MEI. Outras chaves precisam de conferência de titularidade antes da ativação. O preenchimento é opcional.</p></div></div>
      <div className="form-grid">
        <div className="form-field"><label htmlFor="reg-payout_pix_key_type">Tipo da chave Pix</label>
          <select id="reg-payout_pix_key_type" name="payout_pix_key_type" defaultValue={values.payout_pix_key_type ?? ""} aria-invalid={pixError("payout_pix_key_type") ? true : undefined} aria-describedby={pixError("payout_pix_key_type") ? "reg-payout_pix_key_type-error" : undefined}><option value="">Sem chave por enquanto</option>{Object.entries(PIX_KEY_TYPES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
          {pixError("payout_pix_key_type") && <small id="reg-payout_pix_key_type-error" className="field-error">{pixError("payout_pix_key_type")}</small>}</div>
        <div className="form-field"><label htmlFor="reg-payout_pix_key">Chave Pix</label>
          <input id="reg-payout_pix_key" name="payout_pix_key" maxLength={140} autoComplete="off" defaultValue={values.payout_pix_key ?? ""} aria-invalid={pixError("payout_pix_key") ? true : undefined} aria-describedby={pixError("payout_pix_key") ? "reg-payout_pix_key-error" : undefined} />
          {pixError("payout_pix_key") && <small id="reg-payout_pix_key-error" className="field-error">{pixError("payout_pix_key")}</small>}</div>
      </div>
    </section>}
    {selfService && <section className="detail-card signup-review" hidden={hiddenUnless("revisar")}>
      <h2>Confira antes de enviar</h2>
      <dl>{reviewRows.filter(([label]) => !sharedPayout || label !== "Chave Pix para repasses").map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value?.trim() || "—"}</dd></div>)}
        {sharedPayout && <div><dt>Recebimento das antecipações</dt><dd>{matrixBranch ? `${matrixBranch.name} · ${matrixBranch.pix}` : "Chave Pix da ótica principal da rede"}</dd></div>}
      </dl>
      {matrixBranch && <p className="form-microcopy">A filial acompanha o Pix ativo da Matriz após a aprovação.</p>}
      {personType === "pj" && !unit && <p className="form-microcopy">Cartão CNPJ anexado.</p>}
      {unit && <p className="form-microcopy">A CredMaisPay confere os dados antes de ativar a unidade. Só depois da aprovação a unidade começa a vender e a ser cobrada.</p>}
      <p className="form-microcopy">Algo errado? Use Voltar para corrigir; nada é enviado até você tocar em Enviar cadastro.</p>
      <label className="consent-check"><input name="terms" type="checkbox" value="yes" required onChange={() => setTermsError(false)} aria-invalid={termsError || undefined} aria-describedby={termsError ? "reg-terms-error" : undefined} /><span>Li e aceito os <a href="/termos" target="_blank" rel="noreferrer" className="underline">termos de uso</a> e a <a href="/privacidade" target="_blank" rel="noreferrer" className="underline">política de privacidade</a>. Os dados serão conferidos pela CredMaisPay antes da liberação.</span></label>
      {termsError && <small id="reg-terms-error" className="field-error">Marque o aceite dos termos para enviar.</small>}
    </section>}
    {selfService ? <div className="form-submit-row signup-nav">
      {stepIndex > 0 ? <button type="button" className="button-secondary" onClick={goBack}>Voltar</button> : <span />}
      {stepId === "revisar"
        ? <button className="button-primary" type="submit" disabled={pending}>{pending ? "Enviando…" : "Enviar cadastro"}</button>
        : <button className="button-primary" type="button" onClick={goNext}>Continuar</button>}
    </div> : <div className="form-submit-row"><span className="form-microcopy">CPF e CNPJ têm os dígitos conferidos.</span>
      <button className="button-primary" type="submit" disabled={pending}>{pending ? "Salvando…" : mode === "create" ? "Cadastrar loja" : "Salvar cadastro"}</button></div>}
  </form>;
}
