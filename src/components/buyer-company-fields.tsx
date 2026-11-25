import { maskCnpj } from "@/lib/validation/cnpj";

export function BuyerCompanyFields({ prefix, values = {}, readOnly = false }: {
  prefix: string;
  values?: Partial<Record<"buyer_cnpj" | "buyer_legal_name" | "buyer_address", string>>;
  readOnly?: boolean;
}) {
  return <>
    <div className="form-field"><label htmlFor={`${prefix}-cnpj`}>CNPJ da empresa compradora</label>
      <input id={`${prefix}-cnpj`} name="buyer_cnpj" defaultValue={maskCnpj(values.buyer_cnpj ?? "")} onChange={event => { event.currentTarget.value = maskCnpj(event.currentTarget.value); event.currentTarget.setCustomValidity(""); }} required maxLength={18} readOnly={readOnly} /></div>
    <div className="form-field"><label htmlFor={`${prefix}-name`}>Razão social</label>
      <input id={`${prefix}-name`} name="buyer_legal_name" defaultValue={values.buyer_legal_name} autoComplete="organization" required minLength={3} maxLength={180} readOnly={readOnly} /></div>
    <div className="form-field form-field-wide"><label htmlFor={`${prefix}-address`}>Endereço completo da empresa</label>
      <input id={`${prefix}-address`} name="buyer_address" defaultValue={values.buyer_address} required minLength={5} maxLength={300} readOnly={readOnly} /></div>
  </>;
}
