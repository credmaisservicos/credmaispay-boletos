"use client";
import { useActionState, useEffect, useRef } from "react";
import Link from "next/link";
import { saveCustomerRegistration, type CustomerRegistrationState } from "@/app/actions/customer-management";
import { isLegacyImportedCustomerEmail } from "@/lib/customer/email";
import { isAnonymizedRegistration } from "@/lib/customer/registration-name";
import { fillAddressFromCep, UFS } from "@/lib/ui/cep";
import { maskCep, maskCpf, maskPhone } from "@/lib/ui/masks";

export type CustomerRegistration = {
  id:string; store_id:string; full_name:string; cpf:string; phone:string; email:string|null; birth_date:string|null; postal_code:string|null;
  address_line:string|null; address_number:string|null; address_complement:string|null; neighborhood:string|null; city:string|null; state:string|null;
  occupation:string|null; monthly_income_cents:number|null;
};
/** Phone keyboards: digits for CPF and CEP, dialer for the phone, e-mail keys for the e-mail. */
const INPUT_MODES: Partial<Record<keyof CustomerRegistration, "numeric" | "tel" | "email">> = { cpf: "numeric", postal_code: "numeric", phone: "tel", email: "email" };
const MASKS: Partial<Record<keyof CustomerRegistration, (value: string) => string>> = { cpf: maskCpf, phone: maskPhone, postal_code: maskCep };
const AUTOCOMPLETE: Partial<Record<keyof CustomerRegistration, string>> = { full_name: "name", cpf: "off", birth_date: "bday", phone: "tel-national", email: "email", postal_code: "postal-code", address_line: "address-line1", address_complement: "address-line2", city: "address-level2" };
const reais = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function CustomerRegistrationForm({ customer, contactsLocked = false, recoveryHref, prefill }: {
  customer?: CustomerRegistration;
  contactsLocked?: boolean;
  recoveryHref?: string;
  prefill?: { full_name?: string; phone?: string };
}) {
  const [state, action, pending] = useActionState<CustomerRegistrationState, FormData>(saveCustomerRegistration, {});
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.error) errorRef.current?.focus();
  }, [state]);
  if (customer && isAnonymizedRegistration(customer)) return <p role="status">Este cadastro está anonimizado.</p>;

  const existingEmail = customer && !isLegacyImportedCustomerEmail(customer.cpf, customer.email) ? customer.email : null;

  const input = (name: keyof CustomerRegistration, label: string, maxLength: number, type = "text") => {
    const required = ["full_name", "cpf", "phone"].includes(name) || (name === "email" && (!customer || Boolean(existingEmail?.trim())));
    const lockedContact = contactsLocked && (name === "phone" || name === "email");
    const mask = MASKS[name];
    const saved = name === "email" ? existingEmail : customer?.[name];
    const value = String(state.values?.[name] ?? saved ?? prefill?.[name as "full_name" | "phone"] ?? "");
    return <div className="form-field">
      <label htmlFor={`registration-${name}`}>{label}{required && !lockedContact ? " (obrigatório)" : ""}</label>
      <input id={`registration-${name}`} name={name} type={type} inputMode={INPUT_MODES[name]} maxLength={mask ? undefined : maxLength}
        autoComplete={AUTOCOMPLETE[name]} defaultValue={mask ? mask(value) : value}
        onChange={mask && !lockedContact ? (event) => {
          event.currentTarget.value = mask(event.currentTarget.value);
          if (name === "postal_code") void fillAddressFromCep(event.currentTarget, { street: "address_line", neighborhood: "neighborhood", city: "city", state: "state" });
        } : undefined}
        required={required} readOnly={lockedContact} aria-describedby={lockedContact ? "registration-contact-help" : undefined} />
    </div>;
  };

  const uf = state.values?.state ?? customer?.state ?? "";
  return <form action={action} className="decision-form" aria-busy={pending}>
    {customer && <>
      <input type="hidden" name="id" value={customer.id} />
      <input type="hidden" name="store_id" value={customer.store_id} />
      <input type="hidden" name="cpf" value={customer.cpf} />
      <p className="form-microcopy">CPF do cadastro: {customer.cpf}. Este dado permanece fixo.</p>
    </>}
    <fieldset className="task-fields">
      <legend className="font-bold">Identificação e contato</legend>
      {input("full_name", "Nome completo", 180)}
      {!customer && input("cpf", "CPF", 14)}
      {input("phone", "Telefone com DDD", 18, "tel")}
      {input("email", "E-mail", 254, customer ? "text" : "email")}
      {contactsLocked && <p id="registration-contact-help" className="status-explainer col-span-full">Telefone e e-mail estão protegidos. Oriente o cliente a atualizar em Segurança e privacidade no app. Se perdeu acesso ao contato anterior, peça a recuperação ao administrador.</p>}
      {customer && recoveryHref && <p><Link className="button-secondary" href={recoveryHref}>Recuperar contato com verificação</Link></p>}
    </fieldset>
    <details open={Boolean(state.error)}>
      <summary className="disclosure-button">Endereço, nascimento e renda (opcional)</summary>
      <div className="task-fields">
        {input("birth_date", "Nascimento", 10, "date")}
        {input("postal_code", "CEP", 9)}
        {input("address_line", "Endereço", 180)}
        {input("address_number", "Número", 30)}
        {input("address_complement", "Complemento", 100)}
        {input("neighborhood", "Bairro", 100)}
        {input("city", "Cidade", 100)}
        <div className="form-field"><label htmlFor="registration-state">UF</label><select id="registration-state" name="state" autoComplete="address-level1" defaultValue={uf}><option value="">Selecione</option>{UFS.map((item) => <option key={item}>{item}</option>)}
          {uf && !UFS.some((item) => item === uf) && <option value={uf} hidden>{uf}</option>}
        </select></div>
        {input("occupation", "Profissão", 120)}
        <div className="form-field"><label htmlFor="registration-income">Renda mensal (R$)</label><input id="registration-income" name="monthly_income" inputMode="decimal" placeholder="1.500,00" defaultValue={state.values?.monthly_income ?? (customer?.monthly_income_cents == null ? "" : reais.format(customer.monthly_income_cents / 100))} /></div>
      </div>
    </details>
    {state.error && <p ref={errorRef} className="form-error" role="alert" tabIndex={-1}>{state.error}</p>}
    <button className="button-primary" disabled={pending} type="submit">{pending ? "Salvando…" : "Salvar cadastro"}</button>
  </form>;
}
