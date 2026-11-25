import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { documentSrc, PREVIEW_DOCUMENT_IMAGE, PREVIEW_DOCUMENT_PDF } from "../src/lib/preview/document-src.mjs";
import { isAllowedPreviewRequest } from "../src/lib/preview/policy.mjs";

test("real panels open documents only through the audited document route", () => {
  assert.equal(documentSrc("0f8fad5b-d9cb-469f-a165-70867728950e", "application/pdf"), "/api/documentos/0f8fad5b-d9cb-469f-a165-70867728950e");
  assert.equal(documentSrc("x", "image/png", false), "/api/documentos/x");
});

test("the panel preview shows a fictitious static file and keeps the private API closed", () => {
  assert.equal(documentSrc("x", "image/jpeg", true), PREVIEW_DOCUMENT_IMAGE);
  assert.equal(documentSrc("x", "application/pdf", true), PREVIEW_DOCUMENT_PDF);
  for (const path of [PREVIEW_DOCUMENT_IMAGE, PREVIEW_DOCUMENT_PDF]) assert.ok(existsSync(new URL(`../public${path}`, import.meta.url)), path);
  assert.ok(readFileSync(new URL(`../public${PREVIEW_DOCUMENT_PDF}`, import.meta.url)).subarray(0, 5).equals(Buffer.from("%PDF-")));
  assert.equal(isAllowedPreviewRequest("GET", PREVIEW_DOCUMENT_PDF), true);
  assert.equal(isAllowedPreviewRequest("GET", "/api/documentos/x"), false);
});
