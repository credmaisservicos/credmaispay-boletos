"use client";

import { BuyerCompanyFields } from "@/components/buyer-company-fields";

export type FieldBuyerType = "individual" | "company";

export function FieldBuyerCompany({ prefix, type, onChange, values }: {
  prefix: string;
  type: FieldBuyerType;
  onChange: (value: FieldBuyerType) => void;
  values: Record<string, string>;
}) {
  return <>
    <label htmlFor={`${prefix}-type`}>Tipo de comprador</label>
    <select id={`${prefix}-type`} name="buyer_type" value={type} onChange={event => onChange(event.currentTarget.value === "company" ? "company" : "individual")}>
      <option value="company">Empresa compradora</option>
      <option value="individual">Pessoa física</option>
    </select>
    {type === "company" && <BuyerCompanyFields prefix={prefix} values={values} />}
  </>;
}
