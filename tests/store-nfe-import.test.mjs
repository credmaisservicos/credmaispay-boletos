import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { z } from "zod";
import * as nfe from "../src/lib/store/nfe-import.ts";
import { loadTs } from "./_ts-module.mjs";

// Test adapter for the DOM elements consumed by the extractor. ExcelJS already ships this XML parser in the lockfile.
const { SaxesParser } = createRequire(import.meta.resolve("exceljs"))("saxes");
const source = await readFile(new URL("./fixtures/import/nfe-purchase.xml", import.meta.url), "utf8");
const key = "35261100000000000000550010000001231000000014";

function parseXml(xml) {
  const parser = new SaxesParser({ xmlns: true });
  const stack = [];
  let root;
  parser.on("opentag", tag => {
    const node = { localName: tag.local, namespaceURI: tag.uri, children: [], textContent: "", getAttribute: key => tag.attributes[key]?.value ?? null };
    if (stack.length) stack.at(-1).children.push(node); else root = node;
    stack.push(node);
  });
  parser.on("text", text => { if (stack.length) stack.at(-1).textContent += text; });
  parser.on("closetag", () => { stack.pop(); });
  parser.write(xml).close();
  return root;
}

test("the fiscal XML yields only catalog items, keeps decimal precision and replaces the access key with a hash", async () => {
  const rows = await nfe.parseNfeCatalogXml(source, parseXml);
  assert.deepEqual(rows[0], { name: "Caixa óptica QA", supplier_code: "A-01", barcode: "0000000000001", ncm: "90031100", unit: "CX",
    quantity: "3.0000", unit_cost: "10.0050000000", key_hash: createHash("sha256").update(key).digest("hex"), item: 1 });
  assert.equal(rows[1].barcode, null);
  assert.equal(rows[1].quantity, "1.2500");
  assert.doesNotMatch(JSON.stringify(rows), /comprador|Fornecedor sintético|00000000000000|11111111111111|NFe352611/);
  const files = [new File([source], "a.xml"), new File([source], "b.XML")];
  assert.deepEqual(await nfe.readNfeCatalogFiles(files, parseXml), [...rows, ...rows]);
});

test("NF-e selection bounds the input and refuses non-purchase format, invalid key and XML declarations", async () => {
  await assert.rejects(nfe.parseNfeCatalogXml(source.replace("<mod>55</mod>", "<mod>65</mod>"), parseXml), /modelo 55/);
  await assert.rejects(nfe.parseNfeCatalogXml(source.replace(`${key}"`, `${key.slice(0, -1)}9"`), parseXml), /chave de acesso/);
  await assert.rejects(nfe.parseNfeCatalogXml(`<!DOCTYPE NFe>${source}`, () => assert.fail("declared XML reached the parser")), /declaração/);
  await assert.rejects(nfe.readNfeCatalogFiles([new File([source], "nota.pdf")], parseXml), /XML de NF-e/);
  assert.equal(nfe.readNfeMarginBps("25,50"), 2550);
  assert.equal(nfe.readNfeMarginBps("0"), 0);
  assert.equal(nfe.readNfeMarginBps("100"), null);
  assert.equal(nfe.readNfeMarginBps("1.111"), null);
});

test("NF-e staging validates active unit and stock permission before sending only the normalized list", async () => {
  const rows = await nfe.parseNfeCatalogXml(source, parseXml);
  const calls = [];
  let canStock = false;
  const { previewNfeCatalog } = loadTs("src/app/loja/produtos/importar/nfe/actions.ts", {
    zod: { z }, "@/lib/store/import-file": { IMPORT_MAX_BYTES: 262_144 }, "@/lib/store/nfe-import": nfe,
    "@/lib/preview/client": { isPreviewMode: async () => false }, "@/lib/store/permissions": { storeCan: () => canStock },
    "@/lib/store/context": { requireStoreCan: async capability => {
      assert.equal(capability, "produtos_importar");
      return { storeId: "unit-qa", membership: { role: "store_staff" }, client: { rpc: async (name, args) => {
        calls.push([name, args]); return { data: "preview-qa" };
      } } };
    } },
    "next/navigation": { redirect: path => { throw new Error(path); } },
  });
  const data = new FormData();
  data.set("unidade", "other-unit"); data.set("estoque", "sim"); data.set("itens", JSON.stringify(rows)); data.set("margem", "25");
  await assert.rejects(previewNfeCatalog(data), /erro=unidade/);
  data.set("unidade", "unit-qa");
  await assert.rejects(previewNfeCatalog(data), /erro=estoque/);
  assert.deepEqual(calls, []);
  canStock = true;
  await assert.rejects(previewNfeCatalog(data), /lote=preview-qa/);
  assert.deepEqual(calls, [["preview_store_nfe_import", { p_rows: rows, p_margin_bps: 2500, p_stock: true }]]);
});

test("the NF-e margin suggestion is blank until saved and can round-trip zero and hundredths", () => {
  assert.equal(nfe.formatNfeMarginInput(null), "");
  for (const [stored, rendered] of [[0, "0"], [100, "1"], [2550, "25,5"], [9999, "99,99"]]) {
    assert.equal(nfe.formatNfeMarginInput(stored), rendered);
    assert.equal(nfe.readNfeMarginBps(rendered), stored);
  }
});

test("NF-e default settings require the active administrator and an explicit save or removal", async () => {
  const calls = [];
  let role = "store_staff", demo = false;
  const { changeNfeMarginDefault } = loadTs("src/app/loja/produtos/importar/nfe/actions.ts", {
    zod: { z }, "@/lib/store/import-file": { IMPORT_MAX_BYTES: 262_144 }, "@/lib/store/nfe-import": nfe,
    "@/lib/preview/client": { isPreviewMode: async () => demo }, "@/lib/store/permissions": { storeCan: () => true },
    "@/lib/store/context": { requireStoreCan: async capability => {
      assert.equal(capability, "produtos_importar");
      return { storeId: "unit-qa", membership: { role }, client: { rpc: async (name, args) => {
        calls.push([name, args]); return { data: true };
      } } };
    } },
    "next/navigation": { redirect: path => { throw new Error(path); } },
    "next/cache": { revalidatePath: () => {} },
  });
  const form = new FormData();
  form.set("unidade", "unit-qa");
  form.set("ajuste", "salvar");
  form.set("margem", "25,3");
  await assert.rejects(changeNfeMarginDefault(form), /erro=margem-permissao/);
  role = "store_admin";
  demo = true;
  await assert.rejects(changeNfeMarginDefault(form), /erro=demo/);
  demo = false;
  form.set("unidade", "stale-unit");
  await assert.rejects(changeNfeMarginDefault(form), /erro=unidade/);
  form.set("unidade", "unit-qa");
  form.set("margem", "");
  await assert.rejects(changeNfeMarginDefault(form), /erro=margem/);
  form.set("ajuste", "");
  await assert.rejects(changeNfeMarginDefault(form), /erro=margem/);
  assert.deepEqual(calls, []);

  form.set("ajuste", "salvar");
  form.set("margem", "25,3");
  await assert.rejects(changeNfeMarginDefault(form), /margem=salva/);
  form.set("ajuste", "remover");
  await assert.rejects(changeNfeMarginDefault(form), /margem=removida/);
  assert.deepEqual(calls, [
    ["set_store_nfe_margin_default", { p_store_id: "unit-qa", p_margin_bps: 2530 }],
    ["set_store_nfe_margin_default", { p_store_id: "unit-qa", p_margin_bps: null }],
  ]);
});
