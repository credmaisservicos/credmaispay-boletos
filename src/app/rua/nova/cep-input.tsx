"use client";

import { fillAddressFromCep } from "@/lib/ui/cep";

/** CEP field that fills the empty address fields of the form. */
export function CepInput() {
  return <input id="f-cep" name="postal_code" inputMode="numeric" maxLength={9} autoComplete="postal-code"
    onChange={(event) => void fillAddressFromCep(event.currentTarget, { street: "address_line", neighborhood: "neighborhood", city: "city", state: "state" })} />;
}
