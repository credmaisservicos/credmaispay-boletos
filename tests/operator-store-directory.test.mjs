import assert from "node:assert/strict";
import test from "node:test";
import { canInviteStoreBranch, groupStoreDirectory, storeDirectoryQuery, storeDirectoryHref, operatorStoreHref, normalizeStoreDirectorySearch, normalizeStoreDocumentSearch } from "../src/lib/operator/store-directory.mjs";

const storeId = "00000000-0000-4000-8000-000000000002";

test("only an active, independent optics store with a configured Pix can invite a branch", () => {
  const matrix = { active: true, parent_store_id: null, segment: "otica", payout_method: "pix", payout_destination: "demo@example.invalid", payout_pix_key_type: "EMAIL" };
  assert.equal(canInviteStoreBranch(matrix), true);
  for (const change of [{ active: false }, { parent_store_id: "other" }, { segment: "outro" }, { payout_method: "transfer" }, { payout_destination: " " }, { payout_pix_key_type: null }]) {
    assert.equal(canInviteStoreBranch({ ...matrix, ...change }), false);
  }
});

test("groups a matrix and its three branches by the recorded link, regardless of order or name", () => {
  const parent = { id: "main", name: "Ótica", parent_store_id: null };
  const branches = ["east", "north", "west"].map(id => ({ id, name: "Ótica", parent_store_id: parent.id }));
  const sameName = { id: "independent", name: "Ótica", parent_store_id: null };
  const stores = [parent, sameName, ...branches];
  const sorted = [branches[1], sameName, parent, branches[2], branches[0]];
  assert.deepEqual(groupStoreDirectory(stores, sorted), [
    { root: parent, rootMatches: true, branchCount: 3, branches: [branches[1], branches[2], branches[0]] },
    { root: sameName, rootMatches: true, branchCount: 0, branches: [] },
  ]);
});

test("a matching branch retains its matrix as context and keeps other branches outside the filter", () => {
  const parent = { id: "main", parent_store_id: null };
  const matching = { id: "east", parent_store_id: "main" };
  const hidden = { id: "west", parent_store_id: "main" };
  const detached = { id: "north", parent_store_id: "missing" };
  const stores = [parent, matching, hidden, detached];
  assert.deepEqual(groupStoreDirectory(stores, [matching, detached]), [
    { root: parent, rootMatches: false, branchCount: 2, branches: [matching] },
    { root: detached, rootMatches: true, branchCount: 0, branches: [] },
  ]);
  assert.deepEqual(groupStoreDirectory(stores, [parent]), [
    { root: parent, rootMatches: true, branchCount: 2, branches: [] },
  ]);
});

test("matches Portuguese store names and cities without requiring accents", () => {
  assert.equal(normalizeStoreDirectorySearch(" Ótica de São Paulo "), "otica de sao paulo");
  assert.equal(normalizeStoreDirectorySearch(null), "");
});

test("normalizes a formatted CNPJ for the directory pre-creation search", () => {
  assert.equal(normalizeStoreDocumentSearch("11.222.333/0001-81"), "11222333000181");
  assert.equal(normalizeStoreDocumentSearch("  "), "");
});

test("returns to the filtered directory with the opened store selected", () => {
  const context = storeDirectoryQuery("q=Vis%C3%A3o&filtro=atencao&ordem=atraso&previa=other");
  assert.equal(operatorStoreHref(storeId, { aba: "config", voltar: context }, "#conta"), `/operador/lojas/${storeId}?aba=config&voltar=q%3DVis%25C3%25A3o%26filtro%3Datencao%26ordem%3Datraso#conta`);
  assert.equal(storeDirectoryHref(context, storeId), `/operador/lojas?q=Vis%C3%A3o&filtro=atencao&ordem=atraso&previa=${storeId}`);
});

test("preserves the directory page when opening or returning from a store", () => {
  assert.equal(storeDirectoryHref("pagina=22&filtro=semconta", storeId), `/operador/lojas?filtro=semconta&pagina=22&previa=${storeId}`);
  assert.equal(storeDirectoryQuery("pagina=2&pagina=3"), "");
});

test("keeps directory navigation on the operator's own list", () => {
  assert.equal(storeDirectoryHref("https://example.com/?q=external"), "/operador/lojas");
  assert.equal(storeDirectoryHref("q=loja&filtro=invalid&ordem=__proto__&redirect=https://example.com"), "/operador/lojas?q=loja");
  assert.equal(storeDirectoryQuery("q=loja&q=outra"), "");
  assert.equal(storeDirectoryHref(["q=loja"]), "/operador/lojas");
});

test("retains a return from the unfiltered list and distinguishes direct entry", () => {
  assert.equal(storeDirectoryHref(undefined, storeId), "/operador/lojas");
  assert.equal(storeDirectoryHref("", storeId), `/operador/lojas?previa=${storeId}`);
  assert.match(operatorStoreHref(storeId, { voltar: "" }), /\?voltar=$/);
});
