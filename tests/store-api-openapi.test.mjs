import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import test from "node:test";
import { extractText, getDocumentProxy } from "unpdf";
import * as guide from "../src/lib/store/api-guide.ts";
import { apiOperations, buildApiOpenApi } from "../src/lib/store/api-openapi.ts";
import { isAllowedPreviewRequest } from "../src/lib/preview/policy.mjs";
import { loadTs } from "./_ts-module.mjs";
import { readSource } from "./_source.mjs";

test("versioned OpenAPI and the served contract match the runtime schemas", async () => {
  const source = JSON.parse(readFileSync(new URL("../docs/api/openapi.json", import.meta.url), "utf8"));
  const generated = buildApiOpenApi();
  assert.deepEqual(source, JSON.parse(JSON.stringify(generated)));
  const { GET } = loadTs("src/app/api/v1/openapi.json/route.ts", { "@/lib/store/api-openapi": { buildApiOpenApi } });
  assert.deepEqual(await GET().json(), source);
  assert.equal(source.openapi, "3.1.0");
  assert.deepEqual(source.security, [{ storeBearer: [] }]);
  assert.deepEqual(Object.keys(source.webhooks).sort(), ["antecipacao.enviada", "boleto.emitido", "contrato.aceito", "parcela.paga", "parcela.vencida", "solicitacao.aprovada", "solicitacao.recusada"]);
  for (const [event, webhook] of Object.entries(source.webhooks)) {
    assert.deepEqual(webhook.post.security, [{ webhookSignature: [] }]);
    const { example, schema } = webhook.post.requestBody.content["application/json"];
    assert.equal(example.type, event);
    assert.deepEqual(Object.keys(example.data).sort(), [...schema.properties.data.required].sort());
  }
});

test("the published collection matches the contract and contains no credentials", async () => {
  const collection = JSON.parse(readFileSync(new URL("../docs/api/collection.postman.json", import.meta.url), "utf8"));
  const { GET } = loadTs("src/app/desenvolvedores/colecao.json/route.ts", { "@/lib/store/api-guide": guide });
  assert.deepEqual(await GET().json(), collection);
  assert.deepEqual(collection, guide.buildApiCollection());
  assert.equal(collection.variable.find(variable => variable.key === "apiKey").value, "");
  for (const [index, operation] of apiOperations.entries()) {
    const request = collection.item[index].request;
    assert.equal(request.method, operation.method.toUpperCase());
    assert.equal(request.url, `{{baseUrl}}${guide.apiExample(operation).path}`);
    if (operation.bodyExample) assert.deepEqual(JSON.parse(request.body.raw), operation.bodyExample);
  }
});

test("the downloadable guide contains all operations and demo access stays read-only", async () => {
  const { GET } = loadTs("src/app/desenvolvedores/guia.pdf/route.ts", {
    "@/lib/pdf": loadTs("src/lib/pdf.ts", { "server-only": {} }), "@/lib/store/api-guide": guide, "@/lib/store/api-openapi": { API_VERSION: "1.0.0" },
  });
  const response = GET();
  assert.equal(response.headers.get("Content-Type"), "application/pdf");
  const { text, totalPages } = await extractText(await getDocumentProxy(await response.arrayBuffer()), { mergePages: false });
  // One introduction page, one page per operation, then the webhook guide (which may continue on another page).
  assert.ok(totalPages >= apiOperations.length + 2);
  assert.match(text.slice(apiOperations.length + 1).join(" ").replace(/\s+/g, " "), /X-CredMaisPay-Signature/);
  for (const [index, operation] of apiOperations.entries()) assert.ok(text[index + 1].replace(/\s+/g, " ").includes(operation.name.toUpperCase()), operation.id);
  for (const path of ["/desenvolvedores", guide.API_PDF_PATH, guide.API_COLLECTION_PATH, "/api/v1/openapi.json"]) {
    assert.equal(isAllowedPreviewRequest("GET", path), true);
    assert.equal(isAllowedPreviewRequest("POST", path), false);
  }
  assert.equal(isAllowedPreviewRequest("GET", "/api/v1/produtos"), false);
});

test("each operation has a matching route, valid examples, permissions and appropriate errors", () => {
  const generated = buildApiOpenApi();
  for (const operation of apiOperations) {
    const route = `../src/app${operation.path.replace(/\{([^}]+)\}/g, "[$1]")}/route.ts`;
    assert.equal(existsSync(new URL(route, import.meta.url)), true, operation.id);
    assert.match(readSource(new URL(route, import.meta.url)), new RegExp(`export (?:async )?function ${operation.method.toUpperCase()}\\(`));
    assert.ok(operation.schema.safeParse(operation.responseExample).success, operation.id);
    const documented = generated.paths[operation.path][operation.method];
    assert.equal(documented["x-required-scope"], operation.scope);
    assert.ok(documented.responses[429].content["application/problem+json"]);
    for (const parameter of operation.parameters) if (parameter.example !== undefined) assert.ok(parameter.schema.safeParse(parameter.example).success, operation.id);
    if (operation.method === "post") assert.ok(documented.parameters.some(parameter => parameter.name === "Idempotency-Key" && parameter.required));
  }
});

test("the receiver example accepts an authentic event and rejects stale or altered payloads", async () => {
  const { validSignature } = await import(`data:text/javascript,${encodeURIComponent(guide.webhookGuide.verification)}`);
  const secret = "ab".repeat(32);
  const raw = Buffer.from(JSON.stringify(guide.webhookGuide.example));
  const time = Math.floor(Date.now() / 1000);
  const header = (timestamp) => `t=${timestamp},v1=${createHmac("sha256", secret).update(timestamp + ".").update(raw).digest("hex")}`;
  assert.equal(validSignature(header(time), raw, secret), true);
  assert.equal(validSignature(header(time - 360), raw, secret), false);
  assert.equal(validSignature(header(time), Buffer.from(`${raw.toString()} `), secret), false);
  assert.equal(validSignature(null, raw, secret), false);
});
