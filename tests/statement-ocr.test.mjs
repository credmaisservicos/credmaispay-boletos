import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_ts-module.mjs";
import * as attachmentFile from "../src/lib/attachment-file.mjs";

const MAGIC = { "image/jpeg": [0xff, 0xd8, 0xff, 0xe0], "image/png": [0x89, 0x50, 0x4e, 0x47], "application/pdf": [0x25, 0x50, 0x44, 0x46] };

const LINES = { legible: true, truncated: false, lines: [{ page: 1, date: "2026-08-05", amount_cents: 123456, direction: "out", counterparty: "JOAO", description: "PIX" }] };
const ai = (value = LINES) => ({ value, model: "m", inputTokens: 10, outputTokens: 5 });

function setup({ mime = "application/pdf", native = null, configured = true, ocr = null, runs = [], aiText = ai(), aiVision = ai(), stored = null, model = "m", additionalMonths = [] } = {}) {
  const log = { writes: [], calls: [] };
  const docs = [{ id: "doc1", store_id: "st", application_id: "app", mime_type: mime, file_size_bytes: 1000, object_path: "st/app/x", statement_month: "2026-08-01", additional_statement_months: additionalMonths }];
  const tables = { applications: [{ id: "app" }], application_documents: docs, application_statement_runs: runs };
  const admin = {
    from(table) {
      const q = new Proxy({}, { get: (_t, prop) => {
        if (prop === "then") return (resolve) => resolve({ data: tables[table] ?? [], error: null });
        if (prop === "insert") return (row) => { log.writes.push({ table, op: "insert", row }); return Promise.resolve({ error: null }); };
        if (prop === "update") return (values) => { log.writes.push({ table, op: "update", values }); return q; };
        if (prop === "delete") return () => { log.writes.push({ table, op: "delete" }); return q; };
        return () => q;
      } });
      return q;
    },
    rpc: async (name) => {
      log.calls.push(name);
      if (name === "statement_extraction_queue") {
        const run = runs.find((item) => item.document_id === "doc1");
        const pending = !run || (run.status === "failed" && Number(run.attempts) < 3) || (run.status === "processing" && Number(run.attempts) < 3);
        return { data: pending ? docs : [], error: null };
      }
      return { data: true, error: null };
    },
    storage: { from: () => ({ download: async () => ({ data: { arrayBuffer: async () => new Uint8Array(stored ?? MAGIC[mime]).buffer } }) }) },
  };
  const module = loadTs("src/lib/ai/statement-extraction.ts", {
    "server-only": {},
    "@/lib/ai/credit-review": {
      AI_REVIEW_MODEL: model,
      isOpenAi: (name) => name.startsWith("gpt-"),
      aiStatementFromText: async (pages, months) => { log.calls.push({ text: pages, months }); return aiText; },
      aiStatementExtraction: async () => { log.calls.push("vision-ai"); return aiVision; },
    },
    "@/lib/ai/pdf-text": { nativePdfPages: async () => native },
    "@/lib/vision/client": { visionConfigured: () => configured, visionOcr: async () => { log.calls.push("ocr"); return ocr; }, ocrUsable: (r) => r.pages.length > 0 && !r.timed_out && r.pages[0].confidence >= 0.6 },
    "@/lib/capacity/load": { refreshCapacitySnapshot: async () => {} },
    "@/lib/logger": { logger: { warn() {} } },
    "@/lib/attachment-file.mjs": attachmentFile,
  });
  const final = () => log.writes.filter((w) => w.table === "application_statement_runs" && w.op === "update").at(-1).values;
  return { run: () => module.extractPendingStatements(admin), log, final, pages: () => log.writes.filter((w) => w.table === "application_document_pages" && w.op === "insert").flatMap((w) => w.row) };
}
const okOcr = { ok: true, value: { pages: [{ page: 1, text: "05/08 PIX JOAO 1.234,56", chars: 400, confidence: 0.93, unreadable: 0, source: "ocr" }, { page: 2, text: "segunda", chars: 300, confidence: 0.9, unreadable: 0, source: "ocr" }], total_pages: 2, truncated: false, timed_out: false, engine: "e", ms: 9 } };

test("PDF com texto: nem OCR nem IA de visão; evidência por página (pdf_text) gravada", async () => {
  const s = setup({ model: "gpt-ocr-test", native: ["pagina um", "pagina dois"] });
  await s.run();
  assert.ok(!s.log.calls.includes("ocr") && !s.log.calls.includes("vision-ai"));
  assert.equal(s.final().source, "pdf_text");
  assert.deepEqual(s.pages().map((p) => [p.page, p.source]), [[1, "pdf_text"], [2, "pdf_text"]]);
  assert.match(s.pages()[0].text_sha256, /^[0-9a-f]{64}$/);
  assert.equal(s.pages()[0].confidence_bp, null);
});

test("combined PDF is read once and stores only transactions in its three declared months", async () => {
  const months = ["2026-08-01", "2026-07-01", "2026-06-01"];
  const dates = ["2026-08-05", "2026-07-06", "2026-06-07", "2026-05-08"];
  const s = setup({ native: ["merged statement"], additionalMonths: months.slice(1), aiText: ai({ ...LINES, lines: dates.map(date => ({ ...LINES.lines[0], date })) }) });
  await s.run();
  assert.deepEqual(s.log.calls.filter(call => call.text), [{ text: ["merged statement"], months }]);
  const write = s.log.writes.find(entry => entry.table === "application_statement_lines" && entry.op === "insert");
  assert.deepEqual(write.row.map(row => row.occurred_on), dates.slice(0, 3));
});

test("OpenAI configurada lê o extrato escaneado em uma chamada sem depender do worker facial", async () => {
  for (const mime of ["application/pdf", "image/jpeg"]) {
    const s = setup({ model: "gpt-ocr-test", mime, ocr: okOcr });
    await s.run();
    assert.deepEqual(s.log.calls.filter((call) => call === "ocr" || call === "vision-ai"), ["vision-ai"]);
    assert.equal(s.final().source, "vision");
    assert.equal(s.final().ocr_error, null);
    assert.equal(s.final().status, "done");
  }
});

test("PDF/imagem escaneado: OCR local alimenta a IA só com texto (sem imagem), origem ocr e confiança por página", async () => {
  for (const mime of ["application/pdf", "image/jpeg"]) {
    const s = setup({ mime, ocr: okOcr });
    await s.run();
    assert.ok(s.log.calls.includes("ocr"));
    assert.ok(!s.log.calls.includes("vision-ai"), "não paga a leitura por imagem");
    assert.deepEqual(s.log.calls.find((c) => c.text).text, ["05/08 PIX JOAO 1.234,56", "segunda"]);
    assert.equal(s.final().source, "ocr");
    assert.equal(s.final().status, "done");
    assert.deepEqual(s.pages().map((p) => [p.page, p.source, p.confidence_bp]), [[1, "ocr", 9300], [2, "ocr", 9000]]);
  }
});

test("OCR ilegível (baixa confiança) cai para a leitura por imagem e registra o motivo", async () => {
  const s = setup({ ocr: { ok: true, value: { ...okOcr.value, pages: [{ page: 1, text: "??", chars: 400, confidence: 0.2, unreadable: 0, source: "ocr" }] } } });
  await s.run();
  assert.ok(s.log.calls.includes("vision-ai"));
  assert.equal(s.final().source, "vision");
  assert.equal(s.final().ocr_error, "ilegivel");
});

test("worker fora do ar, ocupado ou sem tempo: erro visível no registro e a leitura por imagem continua", async () => {
  for (const reason of ["indisponivel", "ocupado", "tempo_esgotado"]) {
    const s = setup({ ocr: { ok: false, reason } });
    await s.run();
    assert.equal(s.final().ocr_error, reason);
    assert.equal(s.final().source, "vision");
    assert.equal(s.final().status, "done");
  }
});

test("worker não configurado: comportamento anterior preservado, com ocr_error='nao_configurado' (nunca resultado simulado)", async () => {
  const s = setup({ configured: false });
  await s.run();
  assert.ok(!s.log.calls.includes("ocr"));
  assert.equal(s.final().ocr_error, "nao_configurado");
  assert.equal(s.final().source, "vision");
});

test("extrato já lido não é lido de novo (idempotência: sem OCR, sem IA, sem reivindicação)", async () => {
  const s = setup({ ocr: okOcr, runs: [{ document_id: "doc1", status: "done", attempts: 1 }] });
  const result = await s.run();
  assert.deepEqual(result, { read: 0, failed: 0, sampled: 0, claimed: 0, sampleLimit: 40 });
  assert.deepEqual(s.log.calls, ["statement_extraction_queue"]);
});

test("OCR truncado (mais páginas que o limite) marca o extrato como truncado", async () => {
  const s = setup({ ocr: { ok: true, value: { ...okOcr.value, truncated: true } } });
  await s.run();
  assert.equal(s.final().truncated, true);
});

test("extrato cujo conteúdo real não confere com o tipo declarado não vai para OCR nem IA", async () => {
  const s = setup({ mime: "application/pdf", stored: [0x4d, 0x5a, 0x90, 0x00], ocr: okOcr });
  await s.run();
  assert.ok(!s.log.calls.includes("ocr") && !s.log.calls.includes("vision-ai"));
  assert.equal(s.final().status, "unavailable");
  assert.match(s.final().summary, /formato/);
});
