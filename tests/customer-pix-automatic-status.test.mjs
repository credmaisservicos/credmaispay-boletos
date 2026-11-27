import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const { PixAutomaticStatus } = loadTs("src/app/cliente/(app)/compras/[saleId]/pix-automatic-status.tsx", {
  "react/jsx-runtime": jsxRuntime,
});

test("the purchase shows only the recorded automatic Pix state and never a payment or authorization action", () => {
  for (const [status, label] of Object.entries({
    created: "Aguardando confirmação", active: "Autorização ativa", refused: "Autorização recusada",
    cancelled: "Autorização cancelada", expired: "Autorização vencida",
  })) {
    const html = renderToStaticMarkup(PixAutomaticStatus({ status }));
    assert.match(html, /Pix Automático/);
    assert.ok(html.includes(label));
    assert.doesNotMatch(html, /<button|<form|<a\b|QR Code|Copia e cola/);
    if (status === "active") assert.match(html, /O banco confirmou a autorização/);
    if (status === "refused") assert.match(html, /pagamentos já recebidos continuam/);
  }
});

test("no panel is displayed when the status is absent or invalid", () => {
  for (const status of [null, undefined, "unknown", "__proto__", { status: "active", copy_paste: "sensitive" }]) {
    assert.equal(renderToStaticMarkup(PixAutomaticStatus({ status })), "");
  }
});

test("the purchase route binds the read to the customer token, accepted purchase and configured Asaas environment", () => {
  const page = readFileSync(new URL("../src/app/cliente/(app)/compras/[saleId]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /process\.env\.ASAAS_ENV/);
  assert.match(page, /token && purchase.status === "active" && purchase.contract\?\.status === "accepted"[\s\S]{0,180}customer_pix_automatic_status", \{ p_token: token, p_sale_id: saleId, p_environment: pixAutomaticEnvironment \}/);
  assert.match(page, /<PixAutomaticStatus status=\{pixAutomaticStatus\} \/>/);
});
