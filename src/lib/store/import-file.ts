export const IMPORT_MAX_BYTES = 262_144;
export const IMPORT_MAX_ROWS = 500;
export const BULK_IMPORT_MAX_ROWS = 20_000;
export const IMPORT_MAX_COLUMNS = 128;
const bulkImportMaxBytes = 16 * 1024 * 1024;
export const IMPORT_FILE_ACCEPT = ".csv,.xlsx,.json,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export type ImportKind = "customers" | "products";
export type ImportOrigin = "spreadsheet" | "json";
export type ImportInputRow = Record<string, string | number | null>;
export type SpreadsheetRow = { line: number; cells: string[] };
export type ImportSource = { origin: "spreadsheet"; records: SpreadsheetRow[] } | { origin: "json"; rows: ImportInputRow[] };
export type ImportColumnModel = { id: string; name: string; columns: Record<string, string> };

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
export const IMPORT_COLUMN_FIELDS: Record<ImportKind, Record<string, string>> = {
  customers: {
    full_name: "Nome completo", cpf: "CPF", phone: "Telefone com DDD", email: "E-mail", birth_date: "Data de nascimento", postal_code: "CEP",
    address_line: "Endereço", address_number: "Número", address_complement: "Complemento", neighborhood: "Bairro", city: "Cidade", state: "UF",
    occupation: "Profissão", monthly_income_cents: "Renda mensal em centavos", person_type: "Tipo de pessoa", cnpj: "CNPJ", observation: "Observação interna",
  },
  products: { name: "Nome", brand: "Marca", sku: "SKU", barcode: "Código de barras", description: "Descrição", price_cents: "Preço em centavos", cost_cents: "Custo em centavos" },
};
const columns: Record<ImportKind, Record<string, string>> = {
  customers: {
    nome: "full_name", nomecompleto: "full_name", fullname: "full_name", cliente: "full_name", razaosocial: "full_name", cpf: "cpf", telefone: "phone", telefonecomddd: "phone",
    phone: "phone", celular: "phone", fone: "phone", whatsapp: "phone", email: "email", nascimento: "birth_date", datadenascimento: "birth_date", birthdate: "birth_date",
    cep: "postal_code", postalcode: "postal_code", endereco: "address_line", addressline: "address_line", numero: "address_number", addressnumber: "address_number",
    complemento: "address_complement", addresscomplement: "address_complement", bairro: "neighborhood", neighborhood: "neighborhood", cidade: "city", city: "city",
    uf: "state", estado: "state", state: "state", profissao: "occupation", occupation: "occupation", rendamensalcentavos: "monthly_income_cents",
    monthlyincomecents: "monthly_income_cents", tipopessoa: "person_type", persontype: "person_type", cnpj: "cnpj",
    observacao: "observation", observacoes: "observation", observation: "observation", nota: "observation",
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

export function suggestImportColumns(kind: ImportKind, header: string[], model?: Record<string, string>) {
  const aliases = columns[kind];
  return Array.from(header, cell => {
    const key = normalize(cell ?? "");
    if (model && Object.hasOwn(model, key)) return model[key];
    return Object.hasOwn(aliases, key) ? aliases[key] : "";
  });
}

export function importColumnModel(header: string[], selection: string[]) {
  const keys = Array.from(header, cell => normalize(cell ?? ""));
  const stored = keys.flatMap((key, index) => key ? [[key, selection[index] ?? ""] as const] : []);
  if (stored.some(([key]) => key.length > 80) || stored.length > 64) throw new Error("Use até 64 cabeçalhos com até 80 caracteres para salvar o modelo.");
  if (new Set(stored.map(([key]) => key)).size !== stored.length) throw new Error("Renomeie os cabeçalhos repetidos para salvar o modelo.");
  if (keys.some((key, index) => !key && selection[index])) throw new Error("Nomeie as colunas ligadas antes de salvar o modelo.");
  return Object.fromEntries(stored);
}

export function mapImportSpreadsheet(kind: ImportKind, records: SpreadsheetRow[], selected?: string[]): ImportInputRow[] {
  const [header, ...body] = records.filter(record => record.cells.some(Boolean));
  if (!header) return [];
  const mapping = selected ?? suggestImportColumns(kind, header.cells);
  if (mapping.length !== header.cells.length || mapping.some(key => key && !Object.hasOwn(IMPORT_COLUMN_FIELDS[kind], key))) throw new Error("Confira os campos escolhidos para este arquivo.");
  if (kind === "customers" && !mapping.includes("cpf") && !mapping.includes("cnpj")) throw new Error("Inclua a coluna CPF na planilha ou use o modelo.");
  if (kind === "products" && !mapping.some(key => key === "name" || key === "sku" || key === "barcode")) throw new Error("Inclua a coluna Nome, SKU ou Código de barras na planilha.");
  const knownColumns = mapping.filter(Boolean);
  if (new Set(knownColumns).size !== knownColumns.length) throw new Error("Use uma coluna por campo.");
  return body.map(record => {
    const row: ImportInputRow = { line: record.line };
    mapping.forEach((key, index) => {
      if (!key || !record.cells[index]) return;
      const cell = record.cells[index];
      row[key] = centsColumns.has(key) && /^\d{1,11}$/.test(cell) ? Number(cell) : cell;
    });
    return kind === "customers" ? normalizeCustomerType(row) : row;
  });
}

function parseImportCsvRows(content: string, maxRows?: number): SpreadsheetRow[] {
  const text = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const separator = delimiter(text.split("\n").find(line => line.trim()) ?? "");
  const records: SpreadsheetRow[] = [];
  let cells: string[] = [], value = "", quoted = false, line = 1, recordLine = 1;
  function finishRecord() {
    if (!cells.some(Boolean)) return;
    if (maxRows && records.length >= maxRows + 1) throw new Error(`Divida o arquivo em lotes com até ${maxRows.toLocaleString("pt-BR")} linhas.`);
    records.push({ cells, line: recordLine });
  }
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"' && quoted && text[i + 1] === '"') { value += '"'; i += 1; }
    else if (char === '"' && (quoted || value === "")) quoted = !quoted;
    else if (!quoted && (char === separator || char === "\n")) {
      cells.push(value.trim()); value = "";
      if (maxRows && cells.length >= IMPORT_MAX_COLUMNS && char === separator) throw new Error("Use até 128 colunas por linha no CSV.");
      if (char === "\n") { finishRecord(); cells = []; recordLine = line + 1; }
    } else value += char;
    if (char === "\n") line += 1;
  }
  if (quoted) throw new Error("Campo com aspas abertas no CSV.");
  if (cells.length || value) { cells.push(value.trim()); finishRecord(); }
  return records;
}

export function parseImportCsv(kind: ImportKind, content: string): ImportInputRow[] {
  return mapImportSpreadsheet(kind, parseImportCsvRows(content));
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

export async function readImportSource(kind: ImportKind, file: File, mode?: "background"): Promise<ImportSource> {
  const background = mode === "background";
  const maxRows = background ? BULK_IMPORT_MAX_ROWS : IMPORT_MAX_ROWS;
  if (file.size > (background ? bulkImportMaxBytes : IMPORT_MAX_BYTES)) throw new Error(background ? "Selecione um arquivo com até 16 MB." : "Selecione um arquivo com até 256 KB.");
  const format = file.name.split(".").at(-1)?.toLowerCase();
  if (format !== "csv" && format !== "xlsx" && format !== "json") throw new Error("Selecione um arquivo CSV, Excel (.xlsx) ou JSON.");
  const bytes = await file.arrayBuffer();
  if (format === "json") {
    const rows = jsonRows(kind, bytes);
    return { origin: "json", rows: background ? checkBulkImportCount(rows) : checkImportRows(rows) };
  }
  const records = format === "csv" ? parseImportCsvRows(csvText(bytes), background ? maxRows : undefined)
    : await (await import("./import-xlsx.ts")).readImportXlsx(bytes, maxRows);
  if (records.length < 2) throw new Error("Nenhuma linha foi encontrada no arquivo.");
  if (records.length > maxRows + 1) throw new Error(`Divida o arquivo em lotes com até ${maxRows.toLocaleString("pt-BR")} linhas.`);
  return { origin: "spreadsheet", records };
}

export function checkImportRows(rows: ImportInputRow[]) {
  if (!rows.length) throw new Error("Nenhuma linha foi encontrada no arquivo.");
  if (rows.length > IMPORT_MAX_ROWS) throw new Error("Divida o arquivo em lotes com até 500 linhas.");
  if (new TextEncoder().encode(JSON.stringify(rows)).byteLength > IMPORT_MAX_BYTES) throw new Error("Divida o arquivo para que os dados da prévia caibam em 256 KB.");
  return rows;
}

export function checkBulkImportCount(rows: ImportInputRow[]) {
  if (rows.length <= IMPORT_MAX_ROWS || rows.length > BULK_IMPORT_MAX_ROWS) throw new Error("A importação em segundo plano aceita de 501 a 20.000 linhas.");
  return rows;
}

const utf8 = new TextEncoder();
function bulkRowBytes(row: ImportInputRow) {
  // PostgreSQL prints JSONB with spaces and expands exponent-form numbers.
  const values = Object.values(row);
  const exponentBytes = values.filter(value => typeof value === "number" && String(value).includes("e")).length * 330;
  return utf8.encode(JSON.stringify(row)).byteLength + values.length * 2 + exponentBytes;
}

export function bulkImportChunkBytes(rows: ImportInputRow[]) {
  return 2 + rows.reduce((bytes, row, index) => bytes + bulkRowBytes(row) + (index ? 2 : 0), 0);
}

export function splitBulkImportRows(rows: ImportInputRow[]) {
  checkBulkImportCount(rows);
  const chunks: ImportInputRow[][] = [];
  let chunk: ImportInputRow[] = [];
  let bytes = 2;
  for (const [index, row] of rows.entries()) {
    const size = bulkRowBytes(row);
    if (size + 2 > IMPORT_MAX_BYTES) throw new Error(`Revise a linha ${index + 1}. Ela sozinha ultrapassa o limite de envio.`);
    if (chunk.length === IMPORT_MAX_ROWS || bytes + (chunk.length ? 2 : 0) + size > IMPORT_MAX_BYTES) {
      chunks.push(chunk);
      chunk = [];
      bytes = 2;
    }
    bytes += size + (chunk.length ? 2 : 0);
    chunk.push(row);
  }
  chunks.push(chunk);
  return chunks;
}
