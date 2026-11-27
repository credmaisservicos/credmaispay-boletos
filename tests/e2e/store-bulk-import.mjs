// Start Next locally with NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54999 and a fictitious publishable key.
// This mock drives the real page and server actions. PostgreSQL behavior is covered by tests/db/store-bulk-import.sql.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch, pause } from "./_cdp.mjs";
import { sessionCookie, startMockSupabase } from "./_mock-supabase.mjs";

const base = process.argv[2] ?? "http://127.0.0.1:3146";
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
const unit = "00000000-0000-4000-8000-000000000099";
const member = { role: "store_admin", active: true, store_id: unit, units: 1, operator_role: null, staff_profile: null, staff_permissions: {} };
const jobs = new Map();
const uploadOffsets = [];
let loseResponse = true;
const mock = await startMockSupabase(54999, { handle(method, url, args) {
  if (url.pathname === "/auth/v1/user") return { body: { id: "00000000-0000-4000-8000-000000000001", email: "qa@example.invalid", factors: [] } };
  if (method === "HEAD") return { body: null };
  const name = url.pathname.split("/").at(-1);
  if (name === "user_memberships") return { body: [member] };
  if (name === "stores") return { body: [{ id: unit, name: "Unidade QA", segment: "otica" }] };
  if (name === "current_unit") return { body: [member] };
  if (["store_owner_mfa_required", "store_access_terms_required", "store_billing_block", "store_terms_required", "store_feature_enabled"].includes(name)) return { body: false };
  if (name === "import_jobs") return { body: [...jobs.values()].filter(item => item.prepared_at && url.searchParams.get("kind") === `eq.${item.kind}`) };
  if (name === "start_store_bulk_import") {
    const id = args.p_job_id;
    if (!jobs.has(id)) jobs.set(id, { id, total_rows: args.p_total_rows, kind: args.p_kind, mode: args.p_mode, status: "staged", created_rows: 0, updated_rows: 0,
      skipped_rows: 0, rejected_rows: 0, received_rows: 0, created_at: new Date().toISOString(), prepared_at: null, error_code: null,
      rows: [], next_after: null });
    assert.equal(args.p_basis_confirmed, args.p_kind === "customers");
    return { body: id };
  }
  const job = jobs.get(args?.p_job_id);
  if (name === "append_store_bulk_import") {
    uploadOffsets.push([job.kind, args.p_offset]);
    job.received_rows = Math.max(job.received_rows, args.p_offset + args.p_rows.length);
    if (job.kind === "products" && args.p_offset === 500 && loseResponse) {
      loseResponse = false;
      return { status: 500, body: { code: "qa_lost_response" } };
    }
    return { body: job.received_rows };
  }
  if (name === "prepare_store_bulk_import") {
    assert.equal(job.total_rows, job.received_rows);
    job.prepared_at = new Date().toISOString();
    job.rejected_rows = 1;
    job.rows = [{ row_number: 1, source_line: 2, fields: job.kind === "products" ? { sku: "QA-1" } : { full_name: "Pessoa QA" }, normalized_fields: null, proposed_action: "create", error_codes: [] }];
    return { body: null };
  }
  if (name === "queue_store_bulk_import") { job.status = "running"; return { body: null }; }
  if (name === "read_store_bulk_import") return job ? { body: job } : { status: 403, body: { code: "42501" } };
  return { body: [] };
} });
const dir = await mkdtemp(join(tmpdir(), "cmp-bulk-import-ui-"));
let browser;
try {
  const product = join(dir, "produtos.csv");
  const customer = join(dir, "clientes.json");
  await writeFile(product, `Nome;SKU;Preço em centavos\n${Array.from({ length: 501 }, (_, i) => `Produto QA ${i};QA-${i};999`).join("\n")}`);
  await writeFile(customer, JSON.stringify(Array.from({ length: 501 }, (_, i) => ({ full_name: `Pessoa QA ${i}`, cpf: "00000000000", phone: "11900000000" }))));
  browser = await launch(base);
  await browser.send("Page.bringToFront");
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
  await browser.open("/loja/produtos/importar");
  await see("Importar de 501 a 20.000 linhas");
  await browser.clickText("Importar de 501 a 20.000 linhas", "summary");
  await browser.setFiles("details[open] input[type=file]", [product]);
  await see("Ligar colunas");
  await browser.clickText("Usar colunas");
  await see("501 linhas preparadas");
  await browser.clickText("Enviar para conferência");
  await see("Não foi possível confirmar esta parte");
  await browser.clickText("Tentar novamente");
  await see("Aguardando confirmação");
  assert.deepEqual(uploadOffsets, [["products", 0], ["products", 500], ["products", 500]]);
  assert.equal(await browser.evaluate("document.querySelector('a[href*=\"/erros?unidade=\"]')?.search"), `?unidade=${unit}`);
  await browser.clickText("Confirmar e iniciar importação");
  await see("Em processamento");
  const productsJob = [...jobs.values()][0];
  const productsPath = await browser.evaluate("location.pathname");
  productsJob.status = "completed"; productsJob.created_rows = 500;
  await browser.open(productsPath);
  await see("Concluída");
  await see("500 cadastradas");
  assert.equal(await browser.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth"), 0);

  await browser.open("/loja/clientes/importar");
  await see("Importar de 501 a 20.000 linhas");
  await browser.clickText("Importar de 501 a 20.000 linhas", "summary");
  await browser.setFiles("details[open] input[type=file]", [customer]);
  await see("Confirmo que a loja tem base legal");
  const box = "details[open] input[type=checkbox]";
  assert.equal(await browser.evaluate(`document.querySelector(${JSON.stringify(box)})?.checked`), false);
  assert.equal(await browser.evaluate(`document.querySelector('details[open] button[type=submit]')?.disabled`), true);
  await browser.click(box);
  await browser.clickText("Enviar para conferência");
  await see("Importação de clientes");
  await see("Aguardando confirmação");
  assert.deepEqual(uploadOffsets.slice(-2), [["customers", 0], ["customers", 500]]);
  console.log("Importações verificadas no Edge: planilha de produtos com reenvio, confirmação, progresso, CSV com unidade e JSON de clientes com base legal.");
} finally {
  await browser?.close();
  await new Promise(resolve => mock.close().once("close", resolve));
  await rm(dir, { recursive: true, force: true });
}
