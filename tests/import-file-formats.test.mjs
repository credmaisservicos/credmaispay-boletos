import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ExcelJS from "exceljs";
import { IMPORT_MAX_BYTES, checkImportRows, mapImportSpreadsheet, readImportSource } from "../src/lib/store/import-file.ts";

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
