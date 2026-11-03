/** CNPJ without punctuation, upper case. Keeps letters: the Receita issues alphanumeric CNPJs since July 2026. */
export const normalizeCnpj = (input: string) => input.toUpperCase().replace(/[^0-9A-Z]/g, "");

/** 12 letters or digits plus 2 check digits; each character counts as its ASCII code minus 48 (same as before for digits). */
export function isValidCnpj(input: string) {
  const cnpj = normalizeCnpj(input);
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj) || /^(.)\1+$/.test(cnpj)) return false;
  const checkDigit = (length: number, weights: number[]) => {
    const sum = cnpj.slice(0, length).split("").reduce((total, char, index) => total + (char.charCodeAt(0) - 48) * weights[index], 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  const first = checkDigit(12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = checkDigit(13, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return first === Number(cnpj[12]) && second === Number(cnpj[13]);
}

/** 00.000.000/0000-00 (also for alphanumeric CNPJs). */
export const formatCnpj = (input: string) => normalizeCnpj(input).replace(/^([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})([0-9]{2})$/, "$1.$2.$3/$4-$5");

/** Mask while typing: keeps letters and digits, at most 14. */
export const maskCnpj = (value: string) => normalizeCnpj(value).slice(0, 14)
  .replace(/^(.{2})(.)/, "$1.$2").replace(/^(.{2})\.(.{3})(.)/, "$1.$2.$3").replace(/^(.{2}\..{3}\..{3})(.)/, "$1/$2").replace(/^(.{2}\..{3}\..{3}\/.{4})(.)/, "$1-$2");

// Self-check (Receita examples): numeric and alphanumeric.
if (process.env.NODE_ENV !== "production" && (!isValidCnpj("00.000.000/0001-91") || !isValidCnpj("12.ABC.345/01DE-35") || isValidCnpj("12ABC34501DE36"))) {
  throw new Error("isValidCnpj self-check failed");
}
