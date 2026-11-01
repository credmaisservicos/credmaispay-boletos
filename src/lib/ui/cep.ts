/**
 * Address lookup by CEP (ViaCEP, public service; only the CEP is sent). Fills the street,
 * neighborhood, city and state fields of the same form that are still empty, so typed data is
 * never overwritten. Fails silently: the user can always type the address.
 */
export async function fillAddressFromCep(input: HTMLInputElement, fields: { street: string; neighborhood: string; city: string; state: string }) {
  const cep = input.value.replace(/\D/g, "");
  if (cep.length !== 8 || input.dataset.cepLookup === cep) return;
  input.dataset.cepLookup = cep;
  try {
    const response = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return;
    const data = await response.json() as { erro?: boolean; logradouro?: string; bairro?: string; localidade?: string; uf?: string };
    if (data.erro) return;
    const form = input.form;
    if (!form) return;
    const set = (name: string, value: string | undefined) => {
      const field = form.elements.namedItem(name);
      if (field instanceof HTMLInputElement && !field.value.trim() && value) field.value = value;
    };
    set(fields.street, data.logradouro);
    set(fields.neighborhood, data.bairro);
    set(fields.city, data.localidade);
    set(fields.state, data.uf?.toUpperCase());
  } catch {
    // Offline or blocked: manual entry.
  }
}

/** Brazilian mobile/landline check: valid DDD (11-99) and 10 or 11 digits; 11 digits must start with 9. */
export function validPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 10 && digits.length !== 11) return false;
  if (Number(digits.slice(0, 2)) < 11) return false;
  return digits.length === 10 || digits[2] === "9";
}
