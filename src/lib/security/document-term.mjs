// Pure (no node:crypto): the browser uses it to tell a typed CPF/CNPJ from a plain search term.

/**
 * Alphanumeric CNPJ (Receita, July 2026): 12 letters or digits plus 2 check digits, each character worth its ASCII
 * code minus 48. Same rule as isValidCnpj in src/lib/validation/cnpj.ts (kept here so this file runs in plain Node).
 * @param {string} cnpj upper case, no punctuation
 */
function alphanumericCnpj(cnpj) {
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj)) return false;
  const check = (length) => {
    const sum = [...cnpj.slice(0, length)].reduce((total, char, index) => total + (char.charCodeAt(0) - 48) * (((length - 1 - index) % 8) + 2), 0);
    return sum % 11 < 2 ? 0 : 11 - (sum % 11);
  };
  return check(12) === Number(cnpj[12]) && check(13) === Number(cnpj[13]);
}

/**
 * A search term that is a full CPF (11 digits) or CNPJ (14 digits, or the alphanumeric CNPJ with valid check digits),
 * punctuation allowed: its digits (letters upper case). Anything else (names, protocols, partial numbers) is null and
 * may travel as plain text.
 * @param {unknown} value
 * @returns {string | null}
 */
export function documentTerm(value) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!/^[\dA-Za-z.\-/\s]+$/.test(text)) return null;
  if (/[A-Za-z]/.test(text)) {
    // Letters: only a valid alphanumeric CNPJ counts, so names and protocols keep travelling as text.
    const cnpj = text.toUpperCase().replace(/[^0-9A-Z]/g, "");
    return alphanumericCnpj(cnpj) ? cnpj : null;
  }
  const digits = text.replace(/\D/g, "");
  return digits.length === 11 || digits.length === 14 ? digits : null;
}
