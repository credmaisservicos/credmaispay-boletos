/** Categories of a CPF restriction (same values as the database check). */
export const RESTRICTION_CATEGORIES = { golpe: "Golpe", fraude: "Fraude documental", inadimplencia: "Inadimplência", outro: "Outro" };
export const RESTRICTION_IMPORT_LIMIT = 200;

const ALIASES = { golpe: "golpe", fraude: "fraude", "fraude documental": "fraude", inadimplencia: "inadimplencia", "inadimplência": "inadimplencia", outro: "outro", outros: "outro" };

/** "dd/mm/aaaa" or "aaaa-mm-dd" to a real ISO day; null when empty, undefined when invalid. */
export function restrictionDay(text) {
  const value = String(text ?? "").trim();
  if (!value) return null;
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  const match = br ? [value, br[3], br[2], br[1]] : /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return date.getUTCFullYear() === Number(year) && date.getUTCMonth() === Number(month) - 1 && date.getUTCDate() === Number(day) ? `${year}-${month}-${day}` : undefined;
}

/**
 * Parses "cpf;categoria;motivo;validade" lines (header optional, category and validity optional).
 * Returns the valid rows and one error per rejected line, at most `limit` data lines; `today` (ISO day) rejects past validity.
 * @param {string} text
 * @param {string} [today]
 * @param {number} [limit]
 */
export function parseRestrictionCsv(text, today = "", limit = RESTRICTION_IMPORT_LIMIT) {
  const rows = [];
  const errors = [];
  let seen = 0;
  let truncated = false;
  const lines = String(text ?? "").replace(/^﻿/, "").split(/\r\n|\r|\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index];
    if (!raw.trim()) continue;
    const [cpfText = "", categoryText = "", ...rest] = raw.split(";");
    const validityText = rest.length > 1 ? rest[rest.length - 1] : "";
    // The reason may hold semicolons: everything between the category and the last field.
    const reason = (rest.length > 1 ? rest.slice(0, -1) : rest).join(";").trim();
    const cpf = cpfText.replace(/\D/g, "");
    if (seen === 0 && !/\d/.test(cpfText) && /cpf/i.test(cpfText)) { seen = -1; continue; }
    if (seen < 0) seen = 0;
    if (seen >= limit) { truncated = true; break; }
    seen += 1;
    const line = index + 1;
    const category = categoryText.trim() ? ALIASES[categoryText.trim().toLocaleLowerCase("pt-BR")] : "outro";
    const expiresOn = restrictionDay(validityText);
    if (!/^\d{11}$/.test(cpf)) errors.push({ line, cpf: cpfText.trim(), message: "CPF deve ter 11 dígitos." });
    else if (!category) errors.push({ line, cpf, message: "Categoria inválida (golpe, fraude, inadimplencia ou outro)." });
    else if (reason.length < 5 || reason.length > 500) errors.push({ line, cpf, message: "Motivo deve ter de 5 a 500 caracteres." });
    else if (expiresOn === undefined) errors.push({ line, cpf, message: "Validade inválida (use dd/mm/aaaa)." });
    else if (expiresOn && today && expiresOn <= today) errors.push({ line, cpf, message: "Validade deve ser uma data futura." });
    else if (rows.some((row) => row.cpf === cpf)) errors.push({ line, cpf, message: "CPF repetido na lista." });
    else rows.push({ line, cpf, category, reason, expiresOn });
  }
  return { rows, errors, truncated };
}
