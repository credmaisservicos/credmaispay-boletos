import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch } from "./_cdp.mjs";

const url = new URL(process.argv[2] ?? "http://127.0.0.1:3139");
if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname)) {
  throw new Error("Use o servidor local com dados fictícios.");
}
const scratchPrefix = join(tmpdir(), "cmp-document-step-");
const scratch = await mkdtemp(scratchPrefix);
const filename = "documento-ficticio.pdf";
const file = join(scratch, filename);
const selector = "#application-step-2 input[name=identity]";
let browser;
try {
  await writeFile(file, "%PDF-1.4\n% Fictitious upload fixture\n%%EOF\n");
  browser = await launch(url.origin);
  await browser.cookies([["cmp_preview_role", "store_admin"], ["cmp_preview_browser", "1"]]);
  await browser.send("Network.setBypassServiceWorker", { bypass: true });
  await browser.viewport(390, 844);
  await browser.open("/loja/solicitacoes/nova");
  await browser.send("Page.bringToFront");
  assert.match(await browser.text("h1"), /solicitação/i);
  assert.equal(await browser.evaluate("document.querySelectorAll('[data-application-documents]').length"), 0);

  const openStep = async (step) => {
    await browser.evaluate(`document.querySelector('.application-journey li:nth-child(${step + 1}) button').focus()`);
    await browser.key("Enter", "Enter", 13);
    for (let i = 0; i < 50 && !await browser.evaluate(`document.activeElement.id === 'application-step-${step}'`); i++) await browser.pause(100);
    assert.equal(await browser.evaluate("document.activeElement.id"), `application-step-${step}`, "keyboard focus moves into the opened step");
  };
  await browser.type("#full_name", "Cliente fictício QA");
  await openStep(1);
  await browser.type("#proposed_sale_amount", "1.500,01");
  await openStep(2);
  for (let i = 0; i < 50 && !await browser.evaluate(`!!document.querySelector(${JSON.stringify(selector)})`); i++) await browser.pause(100);
  assert.equal(await browser.evaluate("document.querySelector('#application-step-2').open"), true);
  assert.deepEqual(browser.errors, []);
  await browser.setFiles(selector, [file]);
  assert.equal(await browser.evaluate(`(window.qaDocumentInput = document.querySelector(${JSON.stringify(selector)})).files[0]?.name`), filename);

  await openStep(1);
  assert.equal(await browser.evaluate("document.querySelector('#application-step-2').open"), false);
  await openStep(2);
  assert.equal(await browser.evaluate("document.querySelector('#application-step-2').open"), true);
  assert.equal(await browser.evaluate(`window.qaDocumentInput === document.querySelector(${JSON.stringify(selector)}) && window.qaDocumentInput.files[0]?.name`), filename);
  assert.deepEqual(await browser.evaluate(`(() => {
    const data = new FormData(document.querySelector('.application-form'));
    return [data.get('full_name'), data.get('proposed_sale_amount'), data.get('identity')?.name];
  })()`), ["Cliente fictício QA", "1.500,01", filename]);
  assert.deepEqual(browser.errors, []);
  console.log("Cliente, preço e arquivo ficaram no formulário ao trocar de etapa. Documentos carregaram sob demanda.");
} finally {
  await browser?.close();
  if (scratch.startsWith(scratchPrefix)) await rm(scratch, { recursive: true, force: true });
}
