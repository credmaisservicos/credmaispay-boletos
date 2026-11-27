import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { isAllowedPreviewRequest } from "../src/lib/preview/policy.mjs";
import { IMPORT_COLUMN_FIELDS, mapImportSpreadsheet, readImportSource, suggestImportColumns } from "../src/lib/store/import-file.ts";
import { IMPORT_FIELDS_HELP, IMPORT_GUIDE_PATH, IMPORT_TEMPLATES } from "../src/lib/store/import-guide.ts";

test("the guide and downloads are public preview read paths without widening write access", () => {
  const paths = [IMPORT_GUIDE_PATH, ...Object.values(IMPORT_TEMPLATES).flatMap(Object.values)];
  for (const path of paths) {
    assert.equal(isAllowedPreviewRequest("GET", path), true);
    assert.equal(isAllowedPreviewRequest("HEAD", path), true);
    assert.equal(isAllowedPreviewRequest("POST", path), false);
    assert.equal(isAllowedPreviewRequest("GET", `${path}/anything`), false);
  }
  assert.equal(isAllowedPreviewRequest("GET", "/desenvolvedores/recurso-inexistente"), false);
  assert.equal(isAllowedPreviewRequest("GET", "/modelos/importacao/outro.xlsx"), false);
});

test("every public template opens in its importer with a covered column dictionary and synthetic identifiers", async () => {
  for (const [kind, paths] of Object.entries(IMPORT_TEMPLATES)) {
    const dictionary = Object.keys(IMPORT_COLUMN_FIELDS[kind]).sort();
    assert.deepEqual(Object.keys(IMPORT_FIELDS_HELP[kind]).sort(), dictionary);
    for (const [extension, path] of Object.entries(paths)) {
      const data = await readFile(new URL(`../public${path}`, import.meta.url));
      const source = await readImportSource(kind, new File([data], `modelo.${extension}`));
      assert.equal(source.origin, "spreadsheet");
      assert.deepEqual(suggestImportColumns(kind, source.records[0].cells).sort(), dictionary);
      const [row, ...extra] = mapImportSpreadsheet(kind, source.records);
      assert.equal(extra.length, 0);
      if (kind === "customers") {
        assert.equal(row.cpf, "00000000000");
        assert.equal(row.monthly_income_cents, 250000);
        assert.equal(row.birth_date, extension === "xlsx" ? "1990-02-01" : "01/02/1990");
      } else {
        assert.equal(row.barcode, "00001234");
        assert.equal(row.price_cents, 12990);
        assert.equal(row.cost_cents, 8500);
      }
    }
  }
});
