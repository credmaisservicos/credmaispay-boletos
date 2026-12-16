"use client";

import { useActionState, useEffect, useRef } from "react";
import Link from "next/link";
import { saveCustomerRegistration, type CustomerRegistrationState } from "@/app/actions/customer-management";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { isLegacyImportedCustomerEmail } from "@/lib/customer/email";
import { isAnonymizedRegistration } from "@/lib/customer/registration-name";
import { fillAddressFromCep, UFS } from "@/lib/ui/cep";
import { maskCep, maskCpf, maskPhone } from "@/lib/ui/masks";

export type CustomerRegistration = {
  id: string; store_id: string; full_name: string; cpf: string; phone: string; email: string | null; birth_date: string | null; postal_code: string | null;
  address_line: string | null; address_number: string | null; address_complement: string | null; neighborhood: string | null; city: string | null; state: string | null;
  occupation: string | null; monthly_income_cents: number | null;
};

const MODES: Partial<Record<keyof CustomerRegistration, "numeric" | "tel" | "email">> = { cpf: "numeric", postal_code: "numeric", phone: "tel", email: "email" };
const MASKS: Partial<Record<keyof CustomerRegistration, (value: string) => string>> = { cpf: maskCpf, phone: maskPhone, postal_code: maskCep };
const AUTOCOMPLETE: Partial<Record<keyof CustomerRegistration, string>> = { full_name: "name", cpf: "off", birth_date: "bday", phone: "tel-national", email: "email", postal_code: "postal-code", address_line: "address-line1", address_complement: "address-line2", city: "address-level2" };
const money = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function OperatorCustomerRegistrationForm({ customer, contactsLocked, recoveryHref }: { customer: CustomerRegistration; contactsLocked: boolean; recoveryHref?: string }) {
  const [state, action, pending] = useActionState<CustomerRegistrationState, FormData>(saveCustomerRegistration, {});
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (state.error) errorRef.current?.focus(); }, [state.error]);
  if (isAnonymizedRegistration(customer)) return <p>Este cadastro está anonimizado.</p>;
  const email = !isLegacyImportedCustomerEmail(customer.cpf, customer.email) ? customer.email : null;
  const valueOf = (name: keyof CustomerRegistration) => String(state.values?.[name] ?? (name === "email" ? email : customer[name]) ?? "");
  const input = (name: keyof CustomerRegistration, label: string, maxLength: number, type = "text") => {
    const required = ["full_name", "cpf", "phone"].includes(name) || (name === "email" && Boolean(email?.trim()));
    const locked = contactsLocked && (name === "phone" || name === "email");
    const mask = MASKS[name];
    return <label key={name}>{label}{required && !locked ? " (obrigatório)" : ""}<input name={name} type={type} inputMode={MODES[name]} maxLength={mask ? undefined : maxLength} autoComplete={AUTOCOMPLETE[name]} defaultValue={mask ? mask(valueOf(name)) : valueOf(name)} required={required} readOnly={locked} aria-describedby={locked ? "operator-contact-locked" : undefined}
      onChange={mask && !locked ? (event) => { event.currentTarget.value = mask(event.currentTarget.value); if (name === "postal_code") void fillAddressFromCep(event.currentTarget, { street: "address_line", neighborhood: "neighborhood", city: "city", state: "state" }); } : undefined} /></label>;
  };
  const uf = state.values?.state ?? customer.state ?? "";
  return <form action={action} className="a2-customer-registration" aria-busy={pending}>
    <input type="hidden" name="id" value={customer.id} /><input type="hidden" name="store_id" value={customer.store_id} /><input type="hidden" name="cpf" value={customer.cpf} />
    <p>CPF {customer.cpf} permanece fixo neste cadastro.</p>
    <fieldset><legend>Identificação e contato</legend><div className="a2-customer-fields">
      {input("full_name", "Nome completo", 180)}{input("phone", "Telefone com DDD", 18, "tel")}{input("email", "E-mail", 254, "text")}
      {contactsLocked && <p id="operator-contact-locked" className="a2-contact-locked">Telefone e e-mail estão protegidos. Oriente o cliente a atualizar os dados em Segurança e privacidade no app.{recoveryHref && <> Se perdeu acesso ao contato antigo, <Link href={recoveryHref}>inicie uma recuperação verificada</Link>.</>}</p>}
      {recoveryHref && !contactsLocked && <Link href={recoveryHref}>Recuperar contato com verificação</Link>}
    </div></fieldset>
    <details open={Boolean(state.error)}><summary>Endereço, nascimento e renda</summary><div className="a2-customer-fields">
      {input("birth_date", "Nascimento", 10, "date")}{input("postal_code", "CEP", 9)}{input("address_line", "Endereço", 180)}{input("address_number", "Número", 30)}{input("address_complement", "Complemento", 100)}{input("neighborhood", "Bairro", 100)}{input("city", "Cidade", 100)}
      <label>UF<select name="state" autoComplete="address-level1" defaultValue={uf}><option value="">Selecione</option>{UFS.map((item) => <option key={item} value={item}>{item}</option>)}{uf && !UFS.some((item) => item === uf) && <option value={uf} hidden>{uf}</option>}</select></label>
      {input("occupation", "Profissão", 120)}<label>Renda mensal (R$)<input name="monthly_income" inputMode="decimal" placeholder="1.500,00" defaultValue={state.values?.monthly_income ?? (customer.monthly_income_cents == null ? "" : money.format(customer.monthly_income_cents / 100))} /></label>
    </div></details>
    {state.error && <p ref={errorRef} role="alert" tabIndex={-1} className="a2-customer-form-error">{state.error}</p>}
    <AdminSubmit pendingLabel="Salvando…">Salvar cadastro</AdminSubmit>
  </form>;
}
