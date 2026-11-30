import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { loadTs } from "./_ts-module.mjs";

const { heartbeatProblems, backupOffsiteWarning } = loadTs("src/lib/health.ts", { "server-only": {} });

test("AI heartbeat is optional only when the configured provider is disabled", () => {
  const noConfiguration = heartbeatProblems([], 0);
  const configured = heartbeatProblems([], 0, new Set(["analise_ia"]));
  assert.equal(noConfiguration.some(problem => problem.job === "analise_ia"), false);
  assert.equal(configured.find(problem => problem.job === "analise_ia")?.problem, "nunca executou");
});

test("a configured AI heartbeat becomes an alert when stale", () => {
  const problems = heartbeatProblems([
    { job: "analise_ia", last_run_at: "2026-01-01T00:00:00Z", last_ok_at: "2026-01-01T00:00:00Z", last_error: null, details: {} },
  ], Date.parse("2026-01-01T00:11:00Z"), new Set(["analise_ia"]));
  assert.equal(problems.find(problem => problem.job === "analise_ia")?.problem, "atrasado");
});

test("a local-only backup is recognized as a warning for the operator alert", () => {
  assert.equal(backupOffsiteWarning("restore=ok storage=ok offsite=not_configured"), true);
  assert.equal(backupOffsiteWarning("restore=ok storage=ok offsite=ok"), false);
  const problems = heartbeatProblems([{
    job: "backup", last_run_at: "2026-11-22T12:00:00Z", last_ok_at: "2026-11-22T12:00:00Z",
    last_error: null, details: { info: "restore=ok storage=ok offsite=not_configured" },
  }], Date.parse("2026-11-22T12:01:00Z"));
  assert.equal(problems.find(problem => problem.job === "backup")?.problem, "cópia externa não configurada");
});

test("Asaas anomaly panel shows the provider payment ID needed for reconciliation", () => {
  const page = readFileSync(new URL("../src/app/operador/saude/page.tsx", import.meta.url), "utf8");
  assert.match(page, /select\("id, reason, recorded_event_type, recorded_remote_id, received_event_type, received_remote_id/);
  assert.match(page, /Asaas: \{row\.recorded_remote_id\} → \{row\.received_remote_id\}/);
});

test("the offsite warning respects the decision to keep backups only on the server", () => {
  const { backupOffsiteWarning: optional } = loadTs("src/lib/health.ts", { "server-only": {} }, { BACKUP_OFFSITE_OPTIONAL: "true" });
  assert.equal(optional("restore=ok storage=ok offsite=not_configured"), false);
});
