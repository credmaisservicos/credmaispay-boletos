/**
 * Executor sequencial da suíte E2E de sandbox — área: Dinheiro e Cobrança.
 *
 * Uso na VPS sandbox (somente após SANDBOX READY):
 *   cd /opt/credmais-sandbox/current
 *   node --env-file=/opt/credmais-sandbox/private/app.env tests/e2e-sandbox/dinheiro/run-all.mjs
 *
 * Roda cada arquivo um por vez (respeitando limite da VPS 2 vCPU / 8 GB) e apresenta resumo final.
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const suites = [
  "01-parcelas-juros-multa-boletos.mjs",
  "02-baixa-manual-estorno.mjs",
  "03-cobranca-lembretes-acordos.mjs",
  "04-antecipacao-repasse-mensalidades.mjs",
  "05-despesas-conciliacao-fechamento.mjs",
];

let failedSuites = 0;

for (const file of suites) {
  console.log(`\n==================== EXECUTANDO ${file} ====================`);
  const run = spawnSync(process.execPath, [join(dir, file)], {
    stdio: "inherit",
    env: process.env,
  });
  if (run.status !== 0) failedSuites++;
}

console.log(`\n==================== EXECUTANDO 06-sql-invariants.sql ====================`);
const sqlRun = spawnSync(
  "psql",
  ["-h", "127.0.0.1", "-p", "54322", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-f", join(dir, "06-sql-invariants.sql")],
  { stdio: "inherit", env: { ...process.env, PGPASSWORD: "postgres" } },
);
if (sqlRun.status !== 0) failedSuites++;

console.log(`\n==================== RESUMO FINAL DINHEIRO ====================`);
console.log(`Suítes executadas: ${suites.length + 1} | Com achados/falhas: ${failedSuites}`);
process.exitCode = failedSuites > 0 ? 1 : 0;
