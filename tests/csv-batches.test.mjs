import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { platform, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const request = new Request("https://example.invalid/operador/vendas/exportar?loja=masked-filter&q=hidden");

async function withExport(run, { auditAllowed = true, onAudit } = {}) {
  const root = await mkdtemp(join(tmpdir(), "credmais-csv-test-"));
  const audits = [];
  const client = { async rpc(name, args) {
    assert.equal(name, "record_data_export");
    audits.push(args);
    onAudit?.();
    return { data: auditAllowed, error: null };
  } };
  const csv = loadTs("src/lib/csv-batches.ts", {
    "node:os": { tmpdir: () => root, platform }, "@/lib/csv": loadTs("src/lib/csv.ts"),
  });
  const exportCsv = (batches, exportRequest = request) => csv.auditedCsvBatchResponse(
    client, exportRequest, "operador/vendas", "vendas.csv", ["Nome", "CPF", "Ação"], batches,
  );
  try {
    await run({ exportCsv, audits });
    for (let attempt = 0; attempt < 30 && (await readdir(root)).length; attempt++) await setTimeout(10);
    assert.deepEqual(await readdir(root), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("batch export audits the exact count before streaming a masked CSV", async () => {
  await withExport(async ({ exportCsv, audits }) => {
    async function* batches() {
      yield [["Loja A", "12345678901", "=2+2"]];
      assert.deepEqual(audits, []);
      yield [['Loja "B"', "***.***.***-23", "ok;nota"]];
    }
    const response = await exportCsv(batches());
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(audits.length, 1);
    assert.equal(audits[0].p_row_count, 2);
    assert.equal(audits[0].p_full_document, false);
    assert.deepEqual(audits[0].p_filters, ["loja", "q"]);
    assert.equal(audits[0].p_operator_store, null);
    const body = Buffer.from(await response.arrayBuffer()).toString("utf8");
    assert.equal(body, '\uFEFFNome;CPF;Ação\r\nLoja A;***.***.***-01;\'=2+2\r\n"Loja ""B""";***.***.***-23;"ok;nota"');
  });
});

test("a later batch failure discards the staged CSV without recording an export", async () => {
  await withExport(async ({ exportCsv, audits }) => {
    async function* batches() {
      yield [["Secret fixture", "12345678901", "ok"]];
      throw new Error("fixture page failed");
    }
    await assert.rejects(exportCsv(batches()), { message: "fixture page failed" });
    assert.deepEqual(audits, []);
  });
});

test("an unconfirmed audit returns an error without opening a CSV body", async () => {
  await withExport(async ({ exportCsv, audits }) => {
    async function* batches() {
      yield [["Secret fixture", "12345678901", "ok"]];
    }
    const response = await exportCsv(batches());
    assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /Secret fixture/);
    assert.equal(audits[0].p_row_count, 1);
  }, { auditAllowed: false });
});

test("cancelling a streamed body closes the staged file", async () => {
  await withExport(async ({ exportCsv, audits }) => {
    async function* batches() {
      for (let count = 0; count < 120; count++) yield [["large fixture".repeat(1024), "", ""]];
    }
    const response = await exportCsv(batches());
    assert.equal(audits[0].p_row_count, 120);
    await response.body.cancel();
  });
});

test("disconnecting during the audit discards the file before returning a stream", async () => {
  const controller = new AbortController();
  const abortedRequest = new Request(request, { signal: controller.signal });
  await withExport(async ({ exportCsv, audits }) => {
    async function* batches() {
      yield [["Secret fixture", "12345678901", "ok"]];
    }
    await assert.rejects(exportCsv(batches(), abortedRequest), { name: "AbortError" });
    assert.equal(audits[0].p_row_count, 1);
  }, { onAudit: () => controller.abort() });
});
