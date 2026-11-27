export const IMPORT_MAX_BYTES = 262_144;
export const IMPORT_MAX_ROWS = 500;
export const IMPORT_FILE_ACCEPT = ".csv,.xlsx,.json,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export type ImportKind = "customers" | "products";
export type ImportOrigin = "spreadsheet" | "json";
export type ImportInputRow = Record<string, string | number | null>;
export type SpreadsheetRow = { line: number; cells: string[] };

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
const columns: Record<ImportKind, Record<string, string>> = {
  customers: {
    nome: "full_name", nomecompleto: "full_name", fullname: "full_name", cliente: "full_name", cpf: "cpf", telefone: "phone", telefonecomddd: "phone",
    phone: "phone", celular: "phone", fone: "phone", whatsapp: "phone", email: "email", nascimento: "birth_date", datadenascimento: "birth_date", birthdate: "birth_date",
    cep: "postal_code", postalcode: "postal_code", endereco: "address_line", addressline: "address_line", numero: "address_number", addressnumber: "address_number",
    complemento: "address_complement", addresscomplement: "address_complement", bairro: "neighborhood", neighborhood: "neighborhood", cidade: "city", city: "city",
    uf: "state", estado: "state", state: "state", profissao: "occupation", occupation: "occupation", rendamensalcentavos: "monthly_income_cents",
    monthlyincomecents: "monthly_income_cents", tipopessoa: "person_type", persontype: "person_type", cnpj: "cnpj",
  },
  products: {
    name: "name", nome: "name", produto: "name", marca: "brand", brand: "brand", sku: "sku", codigodebarras: "barcode", barcode: "barcode", ean: "barcode", gtin: "barcode",
    descricao: "description", description: "description", precocentavos: "price_cents", precoemcentavos: "price_cents", pricecents: "price_cents",
    custocentavos: "cost_cents", custoemcentavos: "cost_cents", costcents: "cost_cents",
  },
};
const centsColumns = new Set(["price_cents", "cost_cents", "monthly_income_cents"]);

function normalizeCustomerType(row: ImportInputRow) {
  const person = typeof row.person_type === "string" ? normalize(row.person_type) : "";
  if (row.cnpj || person === "pj" || person === "pessoajuridica") row.person_type = "pj";
  else if (person === "pf" || person === "pessoafisica") row.person_type = "pf";
  return row;
}

function delimiter(header: string) {
  const counts = { ";": 0, ",": 0, "\t": 0 };
  let quoted = false;
  for (const char of header) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === ";" || char === "," || char === "\t")) counts[char] += 1;
  }
  return ([";", "\t", ","] as const).reduce((first, next) => counts[next] > counts[first] ? next : first);
}

export function mapImportSpreadsheet(kind: ImportKind, records: SpreadsheetRow[]): ImportInputRow[] {
  const [header, ...body] = records.filter(record => record.cells.some(Boolean));
  if (!header) return [];
  const headers = columns[kind];
  const mapping = header.cells.map(cell => {
    const key = normalize(cell);
    return Object.hasOwn(headers, key) ? headers[key] : null;
  });
  if (kind === "customers" && !mapping.includes("cpf") && !mapping.includes("cnpj")) throw new Error("Inclua a coluna CPF na planilha ou use o modelo.");
  if (kind === "products" && !mapping.some(key => key === "name" || key === "sku" || key === "barcode")) throw new Error("Inclua a coluna Nome, SKU ou Código de barras na planilha.");
  const knownColumns = mapping.filter(Boolean);
  if (new Set(knownColumns).size !== knownColumns.length) throw new Error("Use uma coluna por campo.");
  return body.map(record => {
    const row: ImportInputRow = kind === "customers" ? { line: record.line } : {};
    mapping.forEach((key, index) => {
      if (!key || !record.cells[index]) return;
      const cell = record.cells[index];
      row[key] = centsColumns.has(key) && /^\d{1,11}$/.test(cell) ? Number(cell) : cell;
    });
    return kind === "customers" ? normalizeCustomerType(row) : row;
  });
}

export function parseImportCsv(kind: ImportKind, content: string): ImportInputRow[] {
  const text = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const separator = delimiter(text.split("\n").find(line => line.trim()) ?? "");
  const records: SpreadsheetRow[] = [];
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
  if (quoted) throw new Error("Campo com aspas abertas no CSV.");
  if (cells.length || value) records.push({ cells: [...cells, value.trim()], line: recordLine });
  return mapImportSpreadsheet(kind, records);
}

function csvText(bytes: ArrayBuffer) {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return new TextDecoder("iso-8859-1").decode(bytes); }
}

function jsonRows(kind: ImportKind, bytes: ArrayBuffer): ImportInputRow[] {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!Array.isArray(parsed)) throw new Error("Array required");
    return parsed.map((row: unknown, index): ImportInputRow => {
      if (!row || typeof row !== "object" || Array.isArray(row) || Object.values(row).some(value =>
        value !== null && typeof value !== "string" && (typeof value !== "number" || !Number.isFinite(value)))) throw new Error("Flat row required");
      const values = row as ImportInputRow;
      return kind === "customers" ? normalizeCustomerType({ ...values, line: index + 1 }) : values;
    });
  } catch { throw new Error("O JSON precisa conter uma lista de objetos com texto, números ou nulos."); }
}

export async function readImportFile(kind: ImportKind, file: File): Promise<{ rows: ImportInputRow[]; origin: ImportOrigin }> {
  if (file.size > IMPORT_MAX_BYTES) throw new Error("Selecione um arquivo com até 256 KB.");
  const format = file.name.split(".").at(-1)?.toLowerCase();
  if (format !== "csv" && format !== "xlsx" && format !== "json") throw new Error("Selecione um arquivo CSV, Excel (.xlsx) ou JSON.");
  const bytes = await file.arrayBuffer();
  const rows = format === "csv" ? parseImportCsv(kind, csvText(bytes)) : format === "json" ? jsonRows(kind, bytes)
    : mapImportSpreadsheet(kind, await (await import("./import-xlsx.ts")).readImportXlsx(bytes));
  if (!rows.length) throw new Error("Nenhuma linha foi encontrada no arquivo.");
  if (rows.length > IMPORT_MAX_ROWS) throw new Error("Divida o arquivo em lotes com até 500 linhas.");
  if (new TextEncoder().encode(JSON.stringify(rows)).byteLength > IMPORT_MAX_BYTES) throw new Error("Divida o arquivo para que os dados da prévia caibam em 256 KB.");
  return { rows, origin: format === "json" ? "json" : "spreadsheet" };
}
