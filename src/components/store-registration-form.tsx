"use client";

import { useActionState, useState, type ChangeEvent, type FormEvent } from "react";
import { Building2, MapPin, Phone, UserRound } from "lucide-react";
import { registerStore, updateStoreRegistration } from "@/app/actions/store-registration";
import { submitStoreSignup, submitStoreSignupPublic } from "@/app/actions/store-signup";
import { STORE_SEGMENTS, REGISTRATION_KEYS, validateRegistration, type RegistrationKey, type RegistrationState, type RegistrationValues } from "@/lib/store/registration";
import { fillAddressFromCep, lookupCnpj, type CnpjInfo } from "@/lib/ui/cep";
import { maskCnpj, normalizeCnpj } from "@/lib/validation/cnpj";
import { maskCep, maskCpf, maskPhone } from "@/lib/ui/masks";


/** Complete store registration (create or edit). Errors keep what was typed and point to each field. */
/** "signup" is the public form opened from an invite link (no internal identifier; the store accepts the terms). */
export function StoreRegistrationForm({ mode, storeId, token, initial = {} }: { mode: "create" | "edit" | "signup" | "public"; storeId?: string; token?: string; initial?: RegistrationValues }) {
  const [state, action, pending] = useActionState<RegistrationState, FormData>(mode === "create" ? registerStore : mode === "signup" ? submitStoreSignup : mode === "public" ? submitStoreSignupPublic : updateStoreRegistration, {});
  // Store fills its own registration (invite link or the public site): terms, required e-mail, no internal identifier.
  const selfService = mode === "signup" || mode === "public";
  const values = { ...initial, ...(state.values ?? {}) };
  const [personType, setPersonType] = useState(values.person_type === "pf" ? "pf" : "pj");
  const [segment, setSegment] = useState(values.segment ?? "");
  const [company, setCompany] = useState<CnpjInfo | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [clientErrors, setClientErrors] = useState<RegistrationState["fieldErrors"]>({});
  function validateBeforeSubmit(event: FormEvent<HTMLFormElement>) {
    const formData = new FormData(event.currentTarget);
    const formValues = Object.fromEntries(REGISTRATION_KEYS.map((key) => {
      const value = formData.get(key);
      return [key, typeof value === "string" ? value : ""];
    })) as RegistrationValues;
    const errors: Partial<Record<RegistrationKey, string>> = { ...validateRegistration(formValues, mode === "create").errors };
    if (selfService && !(formValues.responsible_email ?? "").trim()) {
      errors.responsible_email = "Informe o e-mail do responsável: ele recebe o acesso ao painel.";
    }
    if (Object.keys(errors).length) {
      event.preventDefault();
      setClientErrors(errors);
      const first = Object.keys(errors)[0] as RegistrationKey;
      document.getElementById(`reg-${first}`)?.focus();
      return;
    }
    setClientErrors({});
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
  const mask = (fn: (value: string) => string) => (event: ChangeEvent<HTMLInputElement>) => { event.currentTarget.value = fn(event.currentTarget.value); };
  const field = (key: RegistrationKey, label: string, props: Record<string, unknown> = {}, format?: (value: string) => string) => <div className="form-field">
    <label htmlFor={`reg-${key}`}>{label}</label>
    <input id={`reg-${key}`} name={key} defaultValue={format ? format(values[key] ?? "") : values[key] ?? ""} {...props} aria-invalid={error(key) ? true : undefined} aria-describedby={error(key) ? `reg-${key}-error` : undefined} />
    {error(key) && <small id={`reg-${key}-error`} className="field-error">{error(key)}</small>}
  </div>;

  return <form action={action} onSubmit={validateBeforeSubmit} className="store-profile-form" key={JSON.stringify(state.values ?? {})}>
    {storeId && <input type="hidden" name="store_id" value={storeId} />}
    {token && <input type="hidden" name="token" value={token} />}
    {mode === "public" && <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}><label>Não preencha<input name="company_site" tabIndex={-1} autoComplete="off" /></label></div>}
    {state.message && <div className="form-error" role="alert">{state.message}</div>}

    <section className="detail-card">
      <div className="form-panel-heading"><span className="form-step"><Building2 size={15} /></span><div><h2>Identificação</h2><p>Pessoa jurídica (CNPJ) ou autônomo/MEI sem CNPJ (CPF).</p></div></div>
      <fieldset className="weekday-picker mb-3"><legend>Tipo de cadastro</legend>
        <label><input type="radio" name="person_type" value="pj" checked={personType === "pj"} onChange={() => setPersonType("pj")} /> Pessoa jurídica (CNPJ)</label>
        <label><input type="radio" name="person_type" value="pf" checked={personType === "pf"} onChange={() => setPersonType("pf")} /> Pessoa física (CPF)</label>
      </fieldset>
      {personType === "pj" && company && <div className={company.active ? "info-banner" : "form-error"} role="status">Receita Federal: <strong>{company.legalName}</strong> · situação <strong>{company.status || "não informada"}</strong>{company.activity ? ` · ${company.activity}` : ""}. {company.active ? "Os campos vazios foram preenchidos com os dados públicos; confira." : "Empresa não está ativa: confirme antes de cadastrar."}</div>}
      {personType === "pj" && !company && !lookingUp && <p className="form-microcopy mb-2">Digite o CNPJ: o sistema consulta a Receita e preenche razão social, endereço e telefone.</p>}
      <div className="form-grid">
        {field("name", "Nome fantasia (como aparece para o cliente)", { required: true, maxLength: 120 })}
        {personType === "pj" ? field("cnpj", lookingUp ? "CNPJ (consultando a Receita…)" : "CNPJ", { required: true, autoCapitalize: "characters", placeholder: "00.000.000/0000-00", onChange: (event: ChangeEvent<HTMLInputElement>) => void onCnpj(event) }, maskCnpj) : field("owner_cpf", "CPF do titular", { required: true, inputMode: "numeric", placeholder: "000.000.000-00", onChange: mask(maskCpf) }, maskCpf)}
        {field("legal_name", personType === "pj" ? "Razão social" : "Nome completo do titular", { required: true, maxLength: 180 })}
        <div className="form-field"><label htmlFor="reg-segment">Tipo de loja</label>
          <select id="reg-segment" name="segment" value={segment} onChange={(event) => setSegment(event.target.value)} required aria-invalid={error("segment") ? true : undefined} aria-describedby={error("segment") ? "reg-segment-error" : undefined}><option value="" disabled>Escolha</option>{Object.entries(STORE_SEGMENTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
          {error("segment") && <small id="reg-segment-error" className="field-error">{error("segment")}</small>}</div>
        {segment === "outro" && field("segment_other", "Qual tipo?", { required: true, maxLength: 80 })}
        {personType === "pj" && field("state_registration", "Inscrição estadual (opcional)", { maxLength: 30 })}
        {field("opening_date", "Início das atividades (opcional)", { type: "date" })}
        {field("monthly_revenue", "Faturamento mensal aproximado (R$, opcional)", { inputMode: "decimal", placeholder: "Ex.: 50.000,00" })}
        {mode === "create" && field("slug", "Identificador interno (opcional)", { pattern: "[a-z0-9-]{2,120}", placeholder: "gerado pelo nome" })}
      </div>
    </section>

    <section className="detail-card">
      <div className="form-panel-heading"><span className="form-step"><UserRound size={15} /></span><div><h2>Dono ou representante legal</h2><p>Informe os dados pessoais de quem responde pela loja junto à CredMaisPay.</p></div></div>
      <div className="form-grid">
        {field("responsible_name", "Nome completo do dono ou representante", { required: true, maxLength: 120 })}
        {field("responsible_cpf", personType === "pj" ? "CPF do dono ou representante" : "CPF (se diferente do titular)", { inputMode: "numeric", placeholder: "000.000.000-00", onChange: mask(maskCpf), required: personType === "pj" }, maskCpf)}
        {field("responsible_phone", "Celular com DDD", { required: true, type: "tel", placeholder: "(00) 00000-0000", onChange: mask(maskPhone) }, maskPhone)}
        {field("responsible_email", selfService ? "E-mail (recebe o acesso ao painel)" : "E-mail", { type: "email", maxLength: 254, required: selfService })}
      </div>
    </section>

    {selfService && personType === "pj" && <section className="detail-card">
      <div className="form-panel-heading"><span className="form-step"><Building2 size={15} /></span><div><h2>Cartão CNPJ</h2><p>Anexe o comprovante para conferência pela CredMaisPay. O arquivo fica privado.</p></div></div>
      <div className="form-field"><label htmlFor="reg-cnpj-card">Foto ou PDF do cartão CNPJ</label>
        <input id="reg-cnpj-card" name="cnpj_card" type="file" accept="image/jpeg,image/png,application/pdf" required aria-invalid={state.fieldErrors?.cnpj_card ? true : undefined} aria-describedby={state.fieldErrors?.cnpj_card ? "reg-cnpj-card-error" : undefined} />
        {state.fieldErrors?.cnpj_card && <small id="reg-cnpj-card-error" className="field-error">{state.fieldErrors.cnpj_card}</small>}
        <small>JPG, PNG ou PDF · até 5 MB</small>
      </div>
    </section>}

    <section className="detail-card">
      <div className="form-panel-heading"><span className="form-step"><Phone size={15} /></span><div><h2>Contato da loja</h2><p>Aparece no carnê e é usado pela CredMaisPay.</p></div></div>
      <div className="form-grid">
        {field("phone", "Telefone", { required: true, type: "tel", placeholder: "(00) 0000-0000", onChange: mask(maskPhone) }, maskPhone)}
        {field("whatsapp", "WhatsApp (opcional)", { type: "tel", placeholder: "(00) 00000-0000", onChange: mask(maskPhone) }, maskPhone)}
        {field("email", "E-mail", { required: true, type: "email", maxLength: 254 })}
        {field("website", "Site ou Instagram (opcional)", { maxLength: 160, placeholder: "@loja ou https://" })}
      </div>
    </section>

    <section className="detail-card">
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
    {selfService && <label className="consent-check"><input name="terms" type="checkbox" value="yes" required /><span>Li e aceito os <a href="/termos" target="_blank" rel="noreferrer" className="underline">termos de uso</a> e a <a href="/privacidade" target="_blank" rel="noreferrer" className="underline">política de privacidade</a>. Os dados serão conferidos pela CredMaisPay antes da liberação.</span></label>}
    <div className="form-submit-row"><span className="form-microcopy">CPF e CNPJ têm os dígitos conferidos. Para empresas, o cartão CNPJ precisa ser anexado neste cadastro.</span>
      <button className="button-primary" type="submit" disabled={pending}>{pending ? "Salvando…" : mode === "create" ? "Cadastrar loja" : selfService ? "Enviar cadastro" : "Salvar cadastro"}</button></div>
  </form>;
}
