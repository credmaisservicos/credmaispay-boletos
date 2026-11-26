"use client";

import { useActionState, type InputHTMLAttributes } from "react";
import { saveStoreContacts, type StoreContactState } from "@/app/actions/applications";
import { PendingSubmit } from "@/components/pending-submit";

type ContactProps = Omit<InputHTMLAttributes<HTMLInputElement>, "name" | "defaultValue"> & {
  name: "phone" | "email";
  label: string;
  value: string;
  error?: string;
};

function ContactField({ name, label, value, error, ...input }: ContactProps) {
  return <div className="form-field">
    <label htmlFor={input.id}>{label}</label>
    <input {...input} name={name} defaultValue={value} aria-invalid={error ? true : undefined} aria-describedby={error ? input.id + "-error" : undefined} />
  </div>;
}

export function StoreProfileForm({ phone, email }: { phone: string; email: string }) {
  const [state, formAction] = useActionState<StoreContactState, FormData>(saveStoreContacts, {});
  return <form className="store-profile-form" action={formAction} key={JSON.stringify(state.values ?? {})}>
    {state.message && <p className="form-error" role="alert">{state.message}</p>}
    <div className="store-profile-actions store-profile-actions-pair">
      <ContactField name="phone" id="store-phone" label="Telefone" type="tel" autoComplete="tel" maxLength={30} value={state.values?.phone ?? phone} error={state.fieldErrors?.phone} />
      <ContactField name="email" id="store-email" label="E-mail" type="email" autoComplete="email" maxLength={254} value={state.values?.email ?? email} error={state.fieldErrors?.email} />
      <PendingSubmit className="button-primary">Salvar contatos</PendingSubmit>
    </div>
    {state.fieldErrors?.phone && <small id="store-phone-error" className="field-error">Telefone. {state.fieldErrors.phone}</small>}
    {state.fieldErrors?.email && <small id="store-email-error" className="field-error">E-mail. {state.fieldErrors.email}</small>}
  </form>;
}
