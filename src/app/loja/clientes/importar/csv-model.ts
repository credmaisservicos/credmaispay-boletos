/** CSV model for the customer import (also offered on the empty customer list). */
export const CUSTOMER_TEMPLATE = `data:text/csv;charset=utf-8,${encodeURIComponent("﻿nome;cpf;telefone;email;nascimento\nMaria da Silva;000.000.000-00;(11) 90000-0000;maria@email.com;01/02/1990\n")}`;

export type CustomerImportInput = { line: number } & Record<string, string | number | undefined>;

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
const columns: Record<string, string> = {
  nome: "full_name", nomecompleto: "full_name", cliente: "full_name", cpf: "cpf", telefone: "phone", celular: "phone", whatsapp: "phone",
  email: "email", nascimento: "birth_date", datadenascimento: "birth_date", cep: "postal_code", endereco: "address_line",
  numero: "address_number", complemento: "address_complement", bairro: "neighborhood", cidade: "city", uf: "state", estado: "state",
  profissao: "occupation", rendamensalcentavos: "monthly_income_cents", tipopessoa: "person_type", cnpj: "cnpj",
};

export function parseCustomerImportCsv(content: string): CustomerImportInput[] {
  const text = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const firstLine = text.split("\n").find(line => line.trim()) ?? "";
  const separator = [";", "\t", ","].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const records: { cells: string[]; line: number }[] = [];
  let cells: string[] = [], value = "", quoted = false, line = 1, recordLine = 1;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"' && quoted && text[i + 1] === '"') { value += '"'; i += 1; }
    else if (char === '"' && (quoted || value === "")) quoted = !quoted;
    else if (!quoted && (char === separator || char === "\n")) {
      cells.push(value.trim()); value = "";
      if (char === "\n") { records.push({ cells, line: recordLine }); cells = []; recordLine = line + 1; }
    } else value += char;
    if (char === "\n") line += 1;
  }
  if (quoted) throw new Error("Campo com aspas abertas no CSV");
  if (cells.length || value) records.push({ cells: [...cells, value.trim()], line: recordLine });
  const [header, ...body] = records.filter(record => record.cells.some(Boolean));
  if (!header) return [];
  const mapping = header.cells.map(cell => {
    const key = normalize(cell);
    return Object.hasOwn(columns, key) ? columns[key] : null;
  });
  if (!mapping.includes("cpf") && !mapping.includes("cnpj")) throw new Error("Inclua a coluna CPF na planilha ou use o modelo CSV.");
  const knownColumns = mapping.filter(Boolean);
  if (new Set(knownColumns).size !== knownColumns.length) throw new Error("Use uma coluna por campo, por exemplo Telefone ou WhatsApp.");
  return body.map(record => {
    const row: CustomerImportInput = { line: record.line };
    mapping.forEach((key, index) => {
      if (!key || !record.cells[index]) return;
      const cell = record.cells[index];
      row[key] = key === "monthly_income_cents" && /^\d{1,11}$/.test(cell) ? Number(cell) : cell;
    });
    if (row.cnpj || (typeof row.person_type === "string" && ["pj", "pessoajuridica"].includes(normalize(row.person_type)))) row.person_type = "pj";
    else if (typeof row.person_type === "string" && ["pf", "pessoafisica"].includes(normalize(row.person_type))) row.person_type = "pf";
    return row;
  });
}
