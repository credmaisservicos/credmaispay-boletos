import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ExcelJS from "exceljs";
import { IMPORT_MAX_BYTES, checkImportRows, mapImportSpreadsheet, readImportSource } from "../src/lib/store/import-file.ts";
import * as importFile from "../src/lib/store/import-file.ts";

const fixture = async name => new File([await readFile(new URL(`./fixtures/import/${name}`, import.meta.url))], name);
const readImportFile = async (kind, file) => {
  const source = await readImportSource(kind, file);
  return source.origin === "json" ? source : { origin: source.origin, rows: checkImportRows(mapImportSpreadsheet(kind, source.records)) };
};

test("file readers preserve Brazilian text in UTF-8 and Latin-1 and keep ids and cents exact", async () => {
  assert.deepEqual(await readImportFile("customers", await fixture("customers-utf8.csv")), {
    origin: "spreadsheet", rows: [{ line: 2, full_name: "Cliente São José QA", cpf: "00000000000", phone: "11990000000", address_line: "Rua QA, 10" }],
  });
  assert.deepEqual(await readImportFile("products", await fixture("products-latin1.csv")), {
    origin: "spreadsheet", rows: [{ line: 2, name: "Armação QA", sku: "QA-01", barcode: "00001234", price_cents: 12990 }],
  });
});

test("JSON and Excel take the existing mapped rows into their correct origin", async () => {
  assert.deepEqual(await readImportFile("products", await fixture("products.json")), {
    origin: "json", rows: [{ name: "Produto QA", sku: "QA-01", barcode: "00001234", price_cents: 12990 }],
  });
  assert.deepEqual(await readImportFile("customers", await fixture("customers.xlsx")), {
    origin: "spreadsheet", rows: [{ line: 2, full_name: "Pessoa QA", cpf: "00000000000", phone: "11990000000", birth_date: "1998-04-03" }],
  });
  const json = new File(['[{"cnpj":"00000000000000"},{"cpf":"00000000000","email":null}]'], "clientes.JSON");
  assert.deepEqual(await readImportFile("customers", json), {
    origin: "json", rows: [{ line: 1, cnpj: "00000000000000", person_type: "pj" }, { line: 2, cpf: "00000000000", email: null }],
  });
});

test("limits and invalid input stop before file data can go to staging", async () => {
  await assert.rejects(readImportFile("products", new File([new Uint8Array(IMPORT_MAX_BYTES + 1)], "large.xlsx")), /256 KB/);
  await assert.rejects(readImportFile("products", new File(['[{"price_cents":1e400}]'], "invalid.json")), /lista de objetos/);
  await assert.rejects(readImportFile("products", new File([JSON.stringify(Array(501).fill({}))], "oversize.json")), /500 linhas/);
  await assert.rejects(readImportFile("products", new File(["text"], "not-an-excel.xlsx")), /Excel está inválido/);
  await assert.rejects(readImportFile("products", new File(["text"], "legacy.xls")), /Excel \(\.xlsx\)/);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Produtos QA");
  sheet.addRow(["SKU", "Nome", "Preço centavos"]);
  sheet.addRow(["QA-01", "Produto QA", { formula: "1+1", result: 2 }]);
  await assert.rejects(readImportFile("products", new File([await workbook.xlsx.writeBuffer()], "formula.xlsx")), /fórmula/);
});

test("large imports keep 20,000 source lines and stay within each upload's byte and row limits", async () => {
  const name = "Armação ".repeat(70);
  const lines = Array.from({ length: 20_000 }, (_, i) => `${name};QA-${i};12990`);
  const source = await readImportSource("products", new File([`Nome;SKU;Preço centavos\n${lines.join("\n")}`], "large.csv"), "background");
  const rows = mapImportSpreadsheet("products", source.records);
  const chunks = importFile.splitBulkImportRows(rows);
  const encoder = new TextEncoder();
  assert.ok(chunks.length > 40);
  assert.ok(chunks.every(chunk => chunk.length <= 500 && encoder.encode(JSON.stringify(chunk)).byteLength <= IMPORT_MAX_BYTES));
  assert.deepEqual(chunks.flat(), rows);
  assert.equal(rows.at(-1).line, 20_001);
  assert.equal(rows.at(-1).price_cents, 12990);
  assert.throws(() => importFile.splitBulkImportRows(Array(500).fill({ sku: "QA" })), /501/);
  assert.throws(() => importFile.splitBulkImportRows([...rows, {}]), /20.000/);
  assert.throws(() => importFile.splitBulkImportRows([{ name: "ç".repeat(IMPORT_MAX_BYTES) }, ...rows.slice(0, 500)]), /linha 1/);
});

test("large Excel and JSON files share the entry limit without widening the ordinary import", async () => {
  const rows = Array.from({ length: 501 }, (_, i) => ({ name: `Produto ${i}`, sku: `QA-${i}` }));
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Produtos QA");
  sheet.addRow(["Nome", "SKU"]);
  rows.forEach(row => sheet.addRow([row.name, row.sku]));
  const xlsx = new File([await workbook.xlsx.writeBuffer()], "large.xlsx");
  const json = new File([JSON.stringify(rows)], "large.json");
  await assert.rejects(readImportSource("products", xlsx), /500 linhas/);
  await assert.rejects(readImportSource("products", json), /500 linhas/);
  const source = await readImportSource("products", xlsx, "background");
  assert.equal(mapImportSpreadsheet("products", source.records).length, 501);
  assert.deepEqual((await readImportSource("products", json, "background")).rows, rows);
  await assert.rejects(readImportSource("products", new File(["Nome;".repeat(129) + "\nProduto;QA"], "columns.csv"), "background"), /colunas por linha/);
});

test("background Excel accepts 20,000 product lines with several populated fields", async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Produtos QA");
  sheet.addRow(["Nome", "SKU", "Código de barras", "Marca", "Descrição", "Preço centavos", "Custo centavos"]);
  for (let line = 1; line <= 20_000; line++) sheet.addRow([
    `Pneu para frota QA ${line}`, `QA-${line}`, String(line).padStart(13, "0"), `Marca QA ${line}`, `Observação de catálogo QA ${line}`, 13999, 10000,
  ]);
  const source = await readImportSource("products", new File([await workbook.xlsx.writeBuffer()], "products-20000.xlsx"), "background");
  const rows = mapImportSpreadsheet("products", source.records);
  assert.equal(rows.length, 20_000);
  assert.deepEqual(rows.at(-1), { line: 20_001, name: "Pneu para frota QA 20000", sku: "QA-20000", barcode: "0000000020000",
    brand: "Marca QA 20000", description: "Observação de catálogo QA 20000", price_cents: 13999, cost_cents: 10000 });
});
