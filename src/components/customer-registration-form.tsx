"use client";
import { useActionState } from "react";
import Link from "next/link";
import { saveCustomerRegistration, type CustomerRegistrationState } from "@/app/actions/customer-management";

export type CustomerRegistration = {
  id:string; store_id:string; full_name:string; cpf:string; phone:string; email:string; birth_date:string|null; postal_code:string|null;
  address_line:string|null; address_number:string|null; address_complement:string|null; neighborhood:string|null; city:string|null; state:string|null;
  occupation:string|null; monthly_income_cents:number|null;
};
/** Phone keyboards: digits for CPF and CEP, dialer for the phone, e-mail keys for the e-mail. */
const INPUT_MODES: Partial<Record<keyof CustomerRegistration, "numeric" | "tel" | "email">> = { cpf: "numeric", postal_code: "numeric", phone: "tel", email: "email" };
export function CustomerRegistrationForm({customer,contactsLocked=false,recoveryHref,prefill}:{customer?:CustomerRegistration;contactsLocked?:boolean;recoveryHref?:string;prefill?:{full_name?:string;phone?:string}}) {
  const [state,action,pending]=useActionState<CustomerRegistrationState,FormData>(saveCustomerRegistration,{});
  const input=(name:keyof CustomerRegistration,label:string,maxLength:number,type="text")=><div className="form-field"><label htmlFor={`registration-${name}`}>{label}</label><input id={`registration-${name}`} name={name} type={type} inputMode={INPUT_MODES[name]} maxLength={maxLength} defaultValue={state.values?.[name]??customer?.[name]??prefill?.[name as "full_name"|"phone"]??""} required={["full_name","cpf","phone","email"].includes(name)} readOnly={(name==="cpf" && Boolean(customer)) || (contactsLocked && ["phone","email"].includes(name))} /></div>;
  return <form action={action} className="decision-form">
    {customer && <><input type="hidden" name="id" value={customer.id}/><input type="hidden" name="store_id" value={customer.store_id}/></>}
    <p className="form-microcopy">CPF identifica o cadastro e fica fixo após salvar. {contactsLocked ? "Telefone e e-mail estão vinculados ao acesso do cliente. O cliente troca em Segurança e privacidade, confirmando o contato antigo e o novo. Se perdeu o acesso antigo, solicite recuperação ao administrador." : "Confira os contatos com o cliente antes de salvar."}</p>
    {customer && recoveryHref && <p><Link className="button-secondary" href={recoveryHref}>Recuperar contato com verificação</Link></p>}
    <div className="form-grid">{input("full_name","Nome completo",180)}{input("cpf","CPF",14)}{input("phone","Telefone com DDD",18,"tel")}{input("email","E-mail",254,"email")}{input("birth_date","Nascimento (opcional)",10,"date")}{input("postal_code","CEP",9)}{input("address_line","Endereço",180)}{input("address_number","Número",30)}{input("address_complement","Complemento",100)}{input("neighborhood","Bairro",100)}{input("city","Cidade",100)}{input("state","UF",2)}{input("occupation","Profissão",120)}
    <div className="form-field"><label htmlFor="registration-income">Renda mensal (R$)</label><input id="registration-income" name="monthly_income" inputMode="decimal" defaultValue={state.values?.monthly_income??(customer?.monthly_income_cents==null?"":(Number(customer.monthly_income_cents)/100).toFixed(2))} /></div></div>
    {state.error && <p className="form-error" role="alert">{state.error}</p>}
    <button className="button-primary" disabled={pending} type="submit">{pending?"Salvando…":"Salvar cadastro"}</button>
  </form>;
}
