import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const target = loadTs("src/lib/auth/step-up-target.ts");
const { recentMfa, requireFreshMfa } = loadTs("src/lib/auth/step-up.ts", {
  "./step-up-target": target,
  "next/navigation": { redirect: href => { throw Error(href); } },
});

test("step-up accepts only current code verification with AAL2", () => {
  const base = { aal: "aal2", amr: [{ method: "mfa/totp", timestamp: 996 }] };
  assert.equal(recentMfa(base, 300, 1000), true);
  assert.equal(recentMfa(base, 300, 1297), false);
  assert.equal(recentMfa(base, 300, 995), false);
  assert.equal(recentMfa({ ...base, aal: "aal1" }, 300, 1000), false);
  assert.equal(recentMfa({ ...base, amr: [{ method: "password", timestamp: 998 }] }, 300, 1000), false);
  assert.equal(recentMfa({ ...base, amr: ["mfa/totp"] }, 300, 1000), false);
});

test("step-up keeps the intended panel path and rejects external destinations", async () => {
  const kept = "/loja/clientes/exportar?cpf_completo=1";
  assert.equal(target.stepUpReturnPath(kept), kept);
  assert.equal(target.stepUpReturnPath("/unidades/equipe?loja=atual"), "/unidades/equipe?loja=atual");
  assert.equal(target.stepUpReturnPath("/unidades/financeiro/mensalidades?pagina=2"), "/unidades/financeiro/mensalidades?pagina=2");
  assert.equal(target.stepUpReturnPath("/unidades/financeiro/mensalidades-extras"), null);
  for (const bad of ["//example.invalid/loja", "https://example.invalid/loja", "/loja/../../login", "/loja/\\example.invalid/operador"]) {
    assert.equal(target.stepUpReturnPath(bad), null);
  }
  const client = { auth: { getClaims: async () => ({ data: { claims: { aal: "aal2", amr: [] } } }) } };
  await assert.rejects(requireFreshMfa(client, kept), { message: target.stepUpHref(kept) });
});
