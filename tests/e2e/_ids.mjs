// Fresh valid documents per run: fixed numbers collide with data from earlier runs or real stores on the same database.
const pick = (chars, size) => Array.from({ length: size }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
// Mod 11 check digit. Weights grow from the right: CPF 2, 3, 4...; CNPJ 2..9 then restarts at 2.
// Each character counts as its code minus 48 (digits keep their value; Receita's alphanumeric CNPJ letters follow the same rule).
const checkDigit = (base, cnpj) => {
  const sum = [...base].reverse().reduce((total, char, index) => total + (char.charCodeAt(0) - 48) * (cnpj ? (index % 8) + 2 : index + 2), 0) % 11;
  return sum < 2 ? "0" : String(11 - sum);
};
const withDigits = (base, cnpj) => { const one = base + checkDigit(base, cnpj); return one + checkDigit(one, cnpj); };

export const isCpf = (value) => /^\d{11}$/.test(value) && !/^(\d)\1+$/.test(value) && withDigits(value.slice(0, 9), false) === value;
export const isCnpj = (value) => /^[0-9A-Z]{12}\d{2}$/.test(value) && !/^(\d)\1+$/.test(value) && withDigits(value.slice(0, 12), true) === value;

export function freshCpf() {
  for (;;) { const value = withDigits(pick("0123456789", 9), false); if (isCpf(value)) return value; }
}
export function freshCnpj({ alphanumeric = false } = {}) {
  for (;;) { const value = withDigits(pick(alphanumeric ? "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ" : "0123456789", 12), true); if (isCnpj(value)) return value; }
}
export const formatCpf = (value) => `${value.slice(0, 3)}.${value.slice(3, 6)}.${value.slice(6, 9)}-${value.slice(9)}`;
export const maskCpf = (value) => `${value.slice(0, 3)}.***.***-${value.slice(9)}`;
export const formatCnpj = (value) => `${value.slice(0, 2)}.${value.slice(2, 5)}.${value.slice(5, 8)}/${value.slice(8, 12)}-${value.slice(12)}`;
/** Same document with the last check digit changed (must be refused). */
export const wrongDigit = (value) => `${value.slice(0, -1)}${(Number(value.at(-1)) + 1) % 10}`;
