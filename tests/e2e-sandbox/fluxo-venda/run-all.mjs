// Executor sequencial de todas as suítes de E2E do fluxo completo de venda no sandbox.
// Roda um script por vez para respeitar o limite da VPS sandbox (2 vCPU, 8 GB).
//
// Uso no sandbox (Fase 2):
//   node --env-file=/opt/credmais-sandbox/private/app.env tests/e2e-sandbox/fluxo-venda/run-all.mjs

import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const suites = [
  "01-ficha-proposta-e-decisoes.mjs",
  "02-venda-contrato-cliente-identidade.mjs",
  "03-entrega-posvenda-cancelamento.mjs",
];

let failedSuites = 0;
for (const file of suites) {
  console.log(`\n################################################################`);
  console.log(`# Executando ${file}`);
  console.log(`################################################################`);
  const res = spawnSync(process.execPath, [join(dir, file)], {
    stdio: "inherit",
    env: process.env,
  });
  if (res.status !== 0) {
    failedSuites++;
    console.log(`>> ${file} terminou com código ${res.status}`);
  }
}

console.log(`\n================================================================`);
console.log(`CONCLUÍDO: ${suites.length - failedSuites}/${suites.length} suítes sem falhas.`);
console.log(`================================================================`);
process.exit(failedSuites > 0 ? 1 : 0);
