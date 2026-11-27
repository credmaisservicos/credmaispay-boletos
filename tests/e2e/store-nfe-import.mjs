// Run against the local app built with NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54999
// and a fictitious publishable key. This drives the real UI/actions; SQL fixtures prove database writes.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch, pause } from "./_cdp.mjs";
import { sessionCookie, startMockSupabase } from "./_mock-supabase.mjs";

const base = process.argv[2] ?? "http://127.0.0.1:3146";
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
const path = "/loja/produtos/importar/nfe";
const unit = "00000000-0000-4000-8000-000000000099";
const user = { id: "00000000-0000-4000-8000-000000000001", email: "qa@example.invalid", factors: [] };
const member = { role: "store_admin", active: true, store_id: unit, units: 1, operator_role: null, staff_profile: null, staff_permissions: {} };
const firstKey = "35261100000000000000550010000001231000000014";
const secondKey = "35261100000000000000550010000001241000000011";
const hash = key => createHash("sha256").update(key).digest("hex");
const first = { name: "Caixa óptica QA", supplier_code: "A-01", barcode: "0000000000001", ncm: "90031100", unit: "CX",
  quantity: "3.0000", unit_cost: "10.0050000000", key_hash: hash(firstKey), item: 1 };
const fractional = { name: "Lente fracionada QA", supplier_code: "P-02", barcode: null, ncm: "90031910", unit: "KG",
  quantity: "1.2500", unit_cost: "9.1200", key_hash: hash(firstKey), item: 2 };
const second = { ...first, name: "Caixa avulsa QA", supplier_code: "A-03", barcode: "0000000000002", key_hash: hash(secondKey) };
const expected = [first, fractional, second];
const accepted = (item, index, stock, cost, price) => ({
  row_number: index, proposed_action: "create", error_codes: [], normalized_fields: { next: { price_cents: price } },
  fields: { name: item.name, barcode: item.barcode, cost_cents: cost, price_cents: price },
  nfe_data: { item: item.item, supplier_code: item.supplier_code, ncm: item.ncm,
    source_unit: item.unit, quantity: Number(item.quantity), stock_pending: stock },
});

const directory = await mkdtemp(join(tmpdir(), "cmp-nfe-ui-"));
const extraFile = join(directory, "nota-avulsa.xml");
let mock, browser, job, rows, defaultMargin = null;
const operations = [];

try {
  const fixture = new URL("../fixtures/import/nfe-purchase.xml", import.meta.url);
  const xml = await readFile(fixture, "utf8");
  await writeFile(extraFile, xml.replace(firstKey, secondKey).replace(first.name, second.name).replace(first.supplier_code, second.supplier_code)
    .replace(`<cEAN>${first.barcode}</cEAN>`, `<cEAN>${second.barcode}</cEAN>`).replace(/<det nItem="2">[\s\S]*?<\/det>/, ""));

  mock = await startMockSupabase(54999, { handle(method, url, args) {
    if (url.pathname === "/auth/v1/user") return { body: user };
    if (method === "HEAD") return { body: null };
    const name = url.pathname.split("/").at(-1);
    if (name === "user_memberships" || name === "current_unit") return { body: [member] };
    if (name === "stores") return { body: [{ id: unit, name: "Unidade QA", segment: "otica" }] };
    if (["store_owner_mfa_required", "store_access_terms_required", "store_billing_block", "store_terms_required", "store_feature_enabled"].includes(name)) return { body: false };
    if (name === "get_store_nfe_margin_default") return { body: defaultMargin };
    if (name === "set_store_nfe_margin_default") {
      operations.push([name, args]);
      defaultMargin = args.p_margin_bps;
      return { body: true };
    }
    if (name === "preview_store_nfe_import") {
      operations.push([name, args]);
      const stock = args.p_stock;
      rows = [accepted(first, 1, stock, 1001, 1335), stock
        ? { row_number: 2, proposed_action: null, error_codes: ["nfe_stock_quantity"], fields: {}, nfe_data: null, normalized_fields: null }
        : accepted(fractional, 2, false, 912, 1216), accepted(second, 3, stock, 1001, 1335)];
      job = { id: `00000000-0000-4000-8000-00000000800${Number(stock)}`, status: "staged", total_rows: 3,
        nfe_margin_bps: args.p_margin_bps, rejected_rows: Number(stock), nfe_stock_entries: 0, nfe_classified_rows: 0 };
      return { body: job.id };
    }
    if (name === "apply_store_nfe_import" && job?.id === args.p_job_id) {
      operations.push([name, args]);
      const count = rows.filter(row => row.proposed_action).length;
      Object.assign(job, { status: "completed", created_rows: count, updated_rows: 0, nfe_stock_entries: rows.filter(row => row.nfe_data?.stock_pending).length,
        nfe_classified_rows: count });
      return { body: { created: count, stock_entries: job.nfe_stock_entries } };
    }
    if (job && url.searchParams.get("store_id") === `eq.${unit}`) {
      if (name === "import_jobs" && url.searchParams.get("id") === `eq.${job.id}` && url.searchParams.get("created_by") === `eq.${user.id}`) return { body: [job] };
      if (name === "import_rows" && url.searchParams.get("job_id") === `eq.${job.id}` && url.searchParams.get("import_jobs.created_by") === `eq.${user.id}`) return { body: rows };
    }
    return { body: [] };
  } });

  browser = await launch(base);
  await browser.send("Network.setBypassServiceWorker", { bypass: true });
  await browser.cookies([sessionCookie()]);
  await browser.viewport(390);
  async function waitFor(expression) {
    for (let i = 0; i < 125; i++) {
      if (await browser.evaluate(expression).catch(() => false)) return;
      await pause(120);
    }
    throw new Error(`Condição não encontrada ${expression}\n${(await browser.text("main")).slice(0, 1300)}`);
  }
  const see = (text) => waitFor(`document.querySelector('main')?.innerText.includes(${JSON.stringify(text)})`);
  await browser.open(path);
  await browser.send("Page.bringToFront");
  await see("Importar produtos de NF-e");
  assert.ok(mock.calls.some(call => call.url === "/auth/v1/user"), "use o aplicativo configurado com o Supabase fictício");
  await browser.type("form:has(input[value=salvar]) input[name=margem]", "25");
  await browser.clickText("Salvar margem padrão");
  await see("Margem padrão salva nesta unidade");
  assert.deepEqual(operations, [["set_store_nfe_margin_default", { p_store_id: unit, p_margin_bps: 2500 }]]);

  for (const stock of [false, true]) {
    job = rows = null;
    operations.length = 0;
    await browser.open(path);
    await browser.send("Page.bringToFront");
    await waitFor("document.querySelector('form:has(input[name=itens]) input[name=margem]')?.value === '25'");
    const checkbox = "input[name=estoque]";
    assert.equal(await browser.evaluate(`document.querySelector('${checkbox}')?.checked`), false);
    await browser.setFiles("form:has(input[name=itens]) input[type=file]", [fileURLToPath(fixture), extraFile]);
    await see("3 itens lidos");
    if (stock) await browser.click(checkbox);
    await browser.clickText("Gerar prévia");
    await see("Prévia dos itens da NF-e");
    assert.deepEqual(operations, [["preview_store_nfe_import", { p_rows: expected, p_margin_bps: 2500, p_stock: stock }]]);
    for (const value of ["Caixa óptica QA", "Caixa avulsa QA", "GTIN 0000000000001", "3 CX · NCM 90031100",
      "Custo unitário R$ 10,01", "Preço sugerido R$ 13,35"]) {
      assert.ok((await browser.text("main")).replaceAll("\u00a0", " ").includes(value), value);
    }
    assert.equal((await browser.text("main")).includes("Inclui entrada de estoque."), stock);
    await see(stock ? "1 rejeitadas" : "1,25 KG · NCM 90031910");
    await browser.clickText("Aplicar itens válidos");
    await see("Resultado do lote");
    await see(stock ? "2 produtos cadastrados" : "3 produtos cadastrados");
    await see(stock ? "2 entradas de estoque" : "0 entradas de estoque");
    assert.deepEqual(operations[1], ["apply_store_nfe_import", { p_job_id: job.id }]);
    assert.equal(operations.length, 2);
    assert.deepEqual(browser.errors, []);
  }
  console.log("NF-e no Edge local: margem salva, dois XML por lote, campos conferidos e aplicação com e sem estoque.");
} finally {
  await browser?.close();
  if (mock) await new Promise(resolve => mock.close().once("close", resolve));
  await unlink(extraFile).catch(error => { if (error.code !== "ENOENT") throw error; });
  await rmdir(directory);
}
