import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const js = ts.transpileModule(readFileSync(new URL("../src/lib/operator/system-module.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const module = { exports: {} };
new Function("module", "exports", js)(module, module.exports);
const lib = module.exports;

test("LGPD deadline is late, soon or on time", () => {
  assert.deepEqual({ ...lib.lgpdDeadline("2026-11-10", "2026-11-12") }, { days: -2, tone: "late", label: "Atrasado há 2 dia(s)" });
  assert.equal(lib.lgpdDeadline("2026-11-12", "2026-11-12").label, "Vence hoje");
  assert.equal(lib.lgpdDeadline("2026-11-15", "2026-11-12").tone, "soon");
  assert.equal(lib.lgpdDeadline("2026-11-16", "2026-11-12").tone, "ok");
});

test("reply helpers fill sample fields and keep the title within 80 characters", () => {
  assert.deepEqual([...lib.replyFieldsIn("Oi {primeiro_nome}, {protocolo}")], ["{primeiro_nome}", "{protocolo}"]);
  assert.equal(lib.fillReplySample("Oi {primeiro_nome} da {loja}"), "Oi Maria da Loja Exemplo");
  assert.equal(lib.copyTitle("a".repeat(80)).length, 80);
  assert.equal(lib.copyTitle("Segunda via"), "Cópia de Segunda via");
});

test("query match ignores case and accents and needs every word", () => {
  assert.ok(lib.matchesQuery("Pessoa perdeu o celular da 2FA", "celular 2fa"));
  assert.ok(lib.matchesQuery("Conciliação", "conciliacao"));
  assert.ok(!lib.matchesQuery("Conciliação", "conciliacao repasse"));
});

test("days group by São Paulo day in input order", () => {
  const groups = lib.groupByDay([{ at: "2026-11-12T02:00:00Z" }, { at: "2026-11-11T20:00:00Z" }, { at: "2026-11-10T15:00:00Z" }], (row) => row.at);
  assert.deepEqual(groups.map((group) => [group.day, group.rows.length]), [["2026-11-11", 2], ["2026-11-10", 1]]);
});

test("search type accepts only known groups", () => {
  assert.equal(lib.searchType("lojas"), "lojas");
  assert.equal(lib.searchType("x"), "");
});
