import assert from "node:assert/strict";
import test from "node:test";
import { routeSource, readSource } from "./_source.mjs";

const read = (path) => readSource(new URL(`../${path}`, import.meta.url));

test("analysis documents use a tab strip with precheck status and session checks", () => {
  const viewer = read("src/app/operador/analise/operator-document-viewer.tsx");
  assert.match(viewer, /className="a2-doc-tablist" role="tablist"/);
  assert.match(viewer, /precheck ok/);
  assert.match(viewer, /sem leitura/);
  assert.match(viewer, /aria-label="Conferido"/);
  assert.match(viewer, /<iframe key=\{[^}]+\} src=\{fileSrc\(/);
  assert.match(viewer, /documentSrc\(document\.id, document\.mime, preview\)\}#toolbar=0/);
  assert.doesNotMatch(viewer, /className="a2-doc-select"/);
});

test("analysis decision keeps the three choices on one control and opens the next file", () => {
  const decision = read("src/app/operador/analise/operator-credit-decision.tsx");
  const page = routeSource("src/app/operador/analise/page.tsx");
  assert.match(decision, /label: "Pedir info"/);
  assert.match(decision, /Registrar decisão e abrir próxima/);
  assert.match(page, /className="credit-analysis-checklist-fold"/);
});

test("analysis facts expose compact alerts and folded secondary sections", () => {
  const page = routeSource("src/app/operador/analise/page.tsx");
  assert.match(page, /className="analysis-alert-strip"/);
  assert.match(page, /className="analysis-summary-card"/);
  assert.match(page, /className="analysis-folded-section"/);
  assert.match(page, /className="analysis-capacity-fold"/);
});
