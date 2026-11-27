import ExcelJS from "exceljs";
import { IMPORT_MAX_COLUMNS, IMPORT_MAX_ROWS, type SpreadsheetRow } from "./import-file.ts";

const maxEntries = 128;

function validateWorkbookArchive(bytes: ArrayBuffer, maxExpandedBytes: number) {
  const zip = new DataView(bytes);
  const minFooter = Math.max(0, zip.byteLength - 65_557);
  for (let footer = zip.byteLength - 22; footer >= minFooter; footer -= 1) {
    if (zip.getUint32(footer, true) !== 0x06054b50 || footer + 22 + zip.getUint16(footer + 20, true) !== zip.byteLength) continue;
    const entries = zip.getUint16(footer + 10, true);
    let position = zip.getUint32(footer + 16, true);
    const end = position + zip.getUint32(footer + 12, true);
    if (!entries || entries > maxEntries || end > footer) break;
    let expanded = 0;
    for (let i = 0; i < entries; i += 1) {
      if (position + 46 > end || zip.getUint32(position, true) !== 0x02014b50) throw new Error("O arquivo Excel está inválido.");
      expanded += zip.getUint32(position + 24, true);
      if (expanded > maxExpandedBytes) throw new Error("A planilha é muito grande após a leitura. Copie somente a tabela de dados para um arquivo menor.");
      position += 46 + zip.getUint16(position + 28, true) + zip.getUint16(position + 30, true) + zip.getUint16(position + 32, true);
    }
    if (position === end) return;
    break;
  }
  throw new Error("O arquivo Excel está inválido ou possui muitas partes.");
}

export async function readImportXlsx(bytes: ArrayBuffer, maxRows = IMPORT_MAX_ROWS): Promise<SpreadsheetRow[]> {
  validateWorkbookArchive(bytes, (maxRows > IMPORT_MAX_ROWS ? 32 : 8) * 1024 * 1024);
  const workbook = new ExcelJS.Workbook();
  try { await workbook.xlsx.load(bytes); }
  catch { throw new Error("Não foi possível abrir o arquivo Excel. Salve novamente em formato .xlsx."); }
  const sheets = workbook.worksheets.filter(sheet => sheet.actualRowCount > 0);
  if (sheets.length !== 1) throw new Error("O arquivo Excel precisa ter uma única aba com dados.");
  const rows: SpreadsheetRow[] = [];
  sheets[0].eachRow((row, line) => {
    const cells: string[] = [];
    row.eachCell((cell, column) => {
      if (column > IMPORT_MAX_COLUMNS) throw new Error("O arquivo Excel possui colunas demais. Copie somente a tabela de dados.");
      if (cell.type === ExcelJS.ValueType.Formula || cell.type === ExcelJS.ValueType.Error) throw new Error(`Linha ${line} do Excel tem uma fórmula ou erro. Cole seus valores antes de importar.`);
      const value = cell.value;
      if (value instanceof Date) cells[column - 1] = value.toISOString().slice(0, 10);
      else if (typeof value === "number" && Number.isSafeInteger(value) && /^0{2,18}$/.test(cell.numFmt ?? "")) cells[column - 1] = String(value).padStart(cell.numFmt.length, "0");
      else cells[column - 1] = cell.text.trim();
    });
    if (cells.some(Boolean)) rows.push({ line, cells });
    if (rows.length > maxRows + 1) throw new Error(`Divida o arquivo em lotes com até ${maxRows.toLocaleString("pt-BR")} linhas.`);
  });
  return rows;
}
