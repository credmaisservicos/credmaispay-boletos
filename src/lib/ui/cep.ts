/**
 * Address lookup by CEP (ViaCEP, public service; only the CEP is sent). Fills the street,
 * neighborhood, city and state fields of the same form that are still empty, so typed data is
 * never overwritten. Fails silently: the user can always type the address.
 * Returns null when no lookup ran (incomplete or repeated CEP), otherwise whether the CEP was found.
 */
export const UFS = ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"] as const;

const filledByLookup = new WeakMap<HTMLInputElement, Map<string, string>>();

export async function fillAddressFromCep(input: HTMLInputElement, fields: { street: string; neighborhood: string; city: string; state: string }) {
  const cep = input.value.replace(/\D/g, "");
  if (cep.length !== 8 || input.dataset.cepLookup === cep) return null;
  input.dataset.cepLookup = cep;
  const address = await lookupCep(cep);
  // A newer CEP typed meanwhile: this answer belongs to a CEP that is no longer in the field.
  if (input.value.replace(/\D/g, "") !== cep) return null;
  const form = input.form;
  if (!address || !form) return false;
  const filled = filledByLookup.get(input) ?? new Map<string, string>();
  filledByLookup.set(input, filled);
  const set = (name: string, value: string | undefined) => {
    const field = form.elements.namedItem(name);
    // The state is a select in most forms: an unknown UF leaves it empty.
    if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement) || !value) return;
    // Empty, or still holding what a previous lookup wrote (not edited by hand): safe to replace.
    if (field.value.trim() && field.value !== filled.get(name)) return;
    field.value = value;
    if (field.value === value) filled.set(name, value); else filled.delete(name);
  };
  set(fields.street, address.street);
  set(fields.neighborhood, address.neighborhood);
  set(fields.city, address.city);
  set(fields.state, address.state);
  return true;
}

/** ViaCEP answer as address fields; null for an unknown CEP (`{ "erro": true }`) or an unexpected body. */
export function viaCepAddress(data: unknown) {
  if (!data || typeof data !== "object" || "erro" in data) return null;
  const { logradouro, bairro, localidade, uf } = data as Record<string, unknown>;
  const text = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : undefined;
  return { street: text(logradouro), neighborhood: text(bairro), city: text(localidade), state: text(uf)?.toUpperCase() };
}

/** CEP lookup: ViaCEP first, BrasilAPI as fallback (both public; only the CEP is sent). */
export async function lookupCep(cep: string) {
  try {
    const response = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: AbortSignal.timeout(4000) });
    const address = viaCepAddress(response.ok ? await response.json() : null);
    if (address) return address;
  } catch { /* try the fallback */ }
  try {
    const response = await fetch(`https://brasilapi.com.br/api/cep/v2/${cep}`, { signal: AbortSignal.timeout(5000) });
    const data = response.ok ? await response.json() as { street?: string; neighborhood?: string; city?: string; state?: string } : null;
    if (data) return { street: data.street, neighborhood: data.neighborhood, city: data.city, state: data.state?.toUpperCase() };
  } catch { /* manual entry */ }
  return null;
}

const titleCase = (value: string) => value.toLowerCase().replace(/(^|\s|\/|-)(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase()).replace(/ (De|Da|Do|Das|Dos|E)(?= )/g, (word) => word.toLowerCase());

export type CnpjInfo = {
  status: string; active: boolean; legalName: string; tradeName: string; openingDate: string; activity: string;
  phone: string; email: string; postalCode: string; street: string; number: string; complement: string; neighborhood: string; city: string; state: string;
};

/** Public company data from the Receita Federal registry (BrasilAPI). Only the CNPJ is sent. */
export async function lookupCnpj(cnpj: string): Promise<CnpjInfo | null> {
  const digits = cnpj.toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (digits.length !== 14) return null;
  try {
    const response = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${digits}`, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    const data = await response.json() as Record<string, string | null>;
    const street = [data.descricao_tipo_de_logradouro, data.logradouro].filter(Boolean).join(" ");
    return {
      status: data.descricao_situacao_cadastral ?? "", active: (data.descricao_situacao_cadastral ?? "").toUpperCase() === "ATIVA",
      legalName: data.razao_social ?? "", tradeName: data.nome_fantasia ?? "", openingDate: data.data_inicio_atividade ?? "", activity: data.cnae_fiscal_descricao ?? "",
      phone: (data.ddd_telefone_1 ?? "").replace(/\D/g, ""), email: (data.email ?? "").toLowerCase(), postalCode: (data.cep ?? "").replace(/\D/g, ""),
      street: street ? titleCase(street) : "", number: data.numero && data.numero !== "SN" ? data.numero : "", complement: data.complemento ? titleCase(data.complemento) : "",
      neighborhood: data.bairro ? titleCase(data.bairro) : "", city: data.municipio ? titleCase(data.municipio) : "", state: (data.uf ?? "").toUpperCase(),
    };
  } catch {
    return null;
  }
}

/** Brazilian mobile/landline check: valid DDD (11-99) and 10 or 11 digits; 11 digits must start with 9. */
export function validPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 10 && digits.length !== 11) return false;
  if (Number(digits.slice(0, 2)) < 11) return false;
  return digits.length === 10 || digits[2] === "9";
}
