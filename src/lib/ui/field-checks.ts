import { validCpf } from "../validation/cpf.ts";
import { validPhone } from "./cep.ts";

export type CheckedField = "cpf" | "phone" | "postal_code";

/** Inline check of customer fields typed at the counter: "" when valid or still empty (required is checked on submit). */
export function customerFieldError(field: CheckedField, value: string) {
  const digits = value.replace(/\D/g, "");
  if (!digits) return "";
  if (field === "cpf") return digits.length !== 11 ? "O CPF tem 11 números." : validCpf(digits) ? "" : "CPF inválido: confira os dígitos.";
  if (field === "phone") return validPhone(digits) ? "" : "Use DDD + número. Celular tem 9 dígitos e começa com 9.";
  return digits.length === 8 ? "" : "O CEP tem 8 números.";
}
