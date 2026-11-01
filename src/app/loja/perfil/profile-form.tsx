"use client";

import Image from "next/image";
import { useActionState, useEffect, useState, type InputHTMLAttributes } from "react";
import { fillAddressFromCep, lookupCnpj } from "@/lib/ui/cep";
import { Building2, Store } from "lucide-react";
import { saveStoreBillingProfile, type StoreProfileState } from "@/app/actions/applications";

type ProfileKey = "name" | "legal_name" | "cnpj" | "phone" | "email" | "postal_code" | "address_line" | "address_number" | "address_complement" | "neighborhood" | "city" | "state";
type StoreProfile = Record<ProfileKey, string>;
type FieldProps = { name: ProfileKey; id: string; label: string; value: string; error?: string; canEdit: boolean } & Omit<InputHTMLAttributes<HTMLInputElement>, "name" | "id" | "value" | "defaultValue">;

function Field({ name, id, label, value, error, canEdit, ...props }: FieldProps) {
  return <div className="form-field">
    <label htmlFor={id}>{label}</label>
    <input id={id} name={name} defaultValue={value} readOnly={!canEdit} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} {...props} />
    {error && <small id={`${id}-error`} className="field-error">{error}</small>}
  </div>;
}

/** Profile form: on error the typed values stay and each invalid field shows its message. */
export function StoreProfileForm({ store, logoUrl, canEdit }: { store: StoreProfile; logoUrl: string | null; canEdit: boolean }) {
  const [state, formAction, pending] = useActionState<StoreProfileState, FormData>(saveStoreBillingProfile, {});
  // Local preview of a newly chosen logo (as it will appear on the carnet) before saving.
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const field = (name: ProfileKey) => ({ name, value: state.values?.[name] ?? store[name], error: state.fieldErrors?.[name], canEdit });

  // Remount after each failed attempt so the inputs show the values that were sent (React resets forms after actions).
  return <form action={formAction} className="store-profile-form" key={JSON.stringify(state.values ?? {})}>
    {state.message && <div className="form-error mb-4" role="alert">{state.message}</div>}
    <section className="detail-card store-brand-card">
      <div className="form-panel-heading"><span className="form-step"><Store size={15} /></span><div><h2>Marca da loja</h2><p>Use uma imagem quadrada ou horizontal, em PNG, JPG ou WebP.</p></div></div>
      <div className="store-logo-row">
        <div className="store-logo-preview">{preview
          // eslint-disable-next-line @next/next/no-img-element -- local object URL preview, not optimizable.
          ? <img src={preview} alt="Prévia da nova logo" />
          : logoUrl ? <Image src={logoUrl} alt={`Logo de ${store.name}`} width={160} height={100} unoptimized /> : <Building2 size={30} />}</div>
        <div className="form-field"><label htmlFor="store-logo">Logo que aparece no carnê</label><input id="store-logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" disabled={!canEdit} onChange={(event) => { const file = event.currentTarget.files?.[0]; setPreview(file && file.type.startsWith("image/") ? URL.createObjectURL(file) : null); }} aria-invalid={state.fieldErrors?.logo ? true : undefined} /><small className={state.fieldErrors?.logo ? "field-error" : undefined}>{state.fieldErrors?.logo ?? "Até 2 MB. A imagem será pública para aparecer no documento do cliente."}</small></div>
      </div>
    </section>

    <section className="detail-card">
      <div className="form-panel-heading"><span className="form-step">01</span><div><h2>Identificação e contato</h2><p>O nome comercial já cadastrado é mostrado no carnê.</p></div></div>
      <div className="form-grid">
        <div className="form-field"><label htmlFor="store-trade-name">Nome comercial</label><input id="store-trade-name" value={store.name} readOnly /></div>
        <Field {...field("legal_name")} id="legal-name" label="Razão social" maxLength={180} placeholder="Razão social da empresa" />
        <Field {...field("cnpj")} id="cnpj" label="CNPJ" inputMode="numeric" maxLength={18} placeholder="00.000.000/0000-00" onChange={(event) => {
          // Public Receita data (BrasilAPI) fills the empty fields when the CNPJ is complete.
          const input = event.currentTarget; const digits = input.value.replace(/\D/g, "");
          if (digits.length !== 14 || input.dataset.lookup === digits) return;
          input.dataset.lookup = digits;
          void lookupCnpj(digits).then((info) => {
            const form = input.form; if (!info || !form) return;
            const set = (name: string, value: string) => { const element = form.elements.namedItem(name); if (element instanceof HTMLInputElement && !element.readOnly && !element.value.trim() && value) element.value = value; };
            set("legal_name", info.legalName); set("phone", info.phone); set("email", info.email); set("postal_code", info.postalCode);
            set("address_line", info.street); set("address_number", info.number); set("address_complement", info.complement); set("neighborhood", info.neighborhood); set("city", info.city); set("state", info.state);
          });
        }} />
        <Field {...field("phone")} id="store-phone" label="Telefone" type="tel" maxLength={30} placeholder="(00) 00000-0000" />
        <Field {...field("email")} id="store-email" label="E-mail" type="email" maxLength={254} placeholder="contato@sualoja.com.br" />
      </div>
    </section>

    <section className="detail-card">
      <div className="form-panel-heading"><span className="form-step">02</span><div><h2>Endereço da loja</h2><p>O endereço completo pode ser exibido junto à identificação da empresa.</p></div></div>
      <div className="form-grid-address">
        <Field {...field("postal_code")} id="store-postal-code" label="CEP" maxLength={12} inputMode="numeric" onChange={(event) => void fillAddressFromCep(event.currentTarget, { street: "address_line", neighborhood: "neighborhood", city: "city", state: "state" })} />
        <Field {...field("address_line")} id="store-address" label="Endereço" maxLength={180} />
        <Field {...field("address_number")} id="store-number" label="Número" maxLength={30} />
        <Field {...field("address_complement")} id="store-complement" label="Complemento" maxLength={100} />
        <Field {...field("neighborhood")} id="store-neighborhood" label="Bairro" maxLength={100} />
        <Field {...field("city")} id="store-city" label="Cidade" maxLength={100} />
        <Field {...field("state")} id="store-state" label="UF" maxLength={2} autoCapitalize="characters" placeholder="SP" />
      </div>
    </section>
    {canEdit && <div className="form-submit-row"><button className="button-primary" type="submit" disabled={pending}>{pending ? "Salvando…" : "Salvar dados da loja"}</button></div>}
  </form>;
}
