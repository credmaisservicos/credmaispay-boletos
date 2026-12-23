import assert from "node:assert/strict";
import test from "node:test";
import { readSource, routeSource } from "./_source.mjs";

const source = path => readSource(new URL(`../${path}`, import.meta.url));

test("operator health keeps failed queries distinct from empty histories and reports failed alert delivery", () => {
  const page = routeSource("src/app/operador/saude/page.tsx");
  const route = source("src/app/api/cron/saude/route.ts");
  assert.match(page, /data:\s*failures,\s*error:\s*failuresError/);
  assert.match(page, /failuresError\s*\?/);
  assert.match(page, /anomaliesError\s*\?/);
  assert.match(page, /last_error/);
  assert.match(route, /beatsError\s*\|\|\s*error\s*\|\|\s*appErrorsError/);
  assert.match(route, /status:\s*sent\s*\?\s*200\s*:\s*503/);
});

test("a missing offsite backup copy is counted once in system health", () => {
  const page = routeSource("src/app/operador/saude/page.tsx");
  assert.match(page, /offsiteMissing\s*&&\s*!problems\.has\("backup"\)/);
});

test("post-sale forms and the empty state are unavailable if the sale history failed to load", () => {
  const page = source("src/app/loja/vendas-pagas/[id]/page.tsx");
  assert.match(page, /const aftersaleDataReady\s*=\s*!saleError\s*&&\s*!itemError\s*&&\s*!caseError\s*&&\s*!eventError/);
  assert.match(page, /aftersaleDataReady\s*\?/);
  assert.match(page, /hist[oó]rico completo[\s\S]*atendimento duplicado/i);
});

test("signature save handles rejected uploads and always unlocks retry without clearing the canvas", () => {
  const pad = source("src/components/store/signature-pad.tsx");
  assert.match(pad, /try\s*\{[\s\S]*registerCounterSignature/);
  assert.match(pad, /catch\s*\{[\s\S]*Tente novamente[\s\S]*quadro/i);
  assert.match(pad, /finally\s*\{\s*setBusy\(false\);\s*\}/);
  assert.match(pad, /role="alert"/);
});
