import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const registration = loadTs("src/lib/store/registration.ts", {
  "@/lib/validation/cpf": loadTs("src/lib/validation/cpf.ts"),
  "@/lib/validation/cnpj": loadTs("src/lib/validation/cnpj.ts"),
});
const fields = { name: "QA Filial", person_type: "pj", cnpj: "11.222.333/0001-81", legal_name: "Empresa Filial QA",
  segment: "otica", responsible_name: "Responsável QA", responsible_cpf: "529.982.247-25", responsible_phone: "11999990000",
  phone: "1133330000", email: "filial@example.invalid", postal_code: "01001000", address_line: "Rua QA", address_number: "10",
  neighborhood: "Centro", city: "São Paulo", state: "SP", terms: "yes", payout_pix_key: "informado@example.invalid", payout_pix_key_type: "EMAIL" };

function makeSubmission({ role = "store_admin", error = null } = {}) {
  const calls = [];
  const paths = [];
  const { submitUnitSignup } = loadTs("src/app/actions/units.ts", {
    zod: { z }, "@/lib/store/registration": registration,
    "next/cache": { revalidatePath: path => paths.push(path) },
    "next/navigation": { redirect: path => { throw new Error(path); } },
    "@/lib/auth/access": { getAccessContext: async () => ({ user: { email: "owner@example.invalid" }, membership: { active: true, role },
      client: { rpc: async (name, args) => { calls.push({ name, args }); return { error }; } } }) },
  });
  return { submit: values => {
    const form = new FormData();
    for (const [name, value] of Object.entries({ ...fields, ...values })) form.set(name, value);
    return submitUnitSignup({}, form);
  }, calls, paths };
}

test("the matrix branch action strips client-supplied Pix and keeps the branch's own contact and address", async () => {
  const { submit, calls, paths } = makeSubmission();
  await assert.rejects(submit({ matrix_branch: "yes", matrix_parent_store_id: "another store" }), /\/unidades\?solicitada=filial/);
  assert.equal(calls[0].name, "submit_matrix_branch_signup");
  const { p_data: recorded } = calls[0].args;
  assert.equal(recorded.cnpj, "11222333000181");
  assert.equal(recorded.address_line, "Rua QA");
  assert.equal(recorded.responsible_email, "owner@example.invalid");
  assert.equal(Object.hasOwn(recorded, "payout_pix_key"), false);
  assert.equal(Object.hasOwn(recorded, "matrix_parent_store_id"), false);
  assert.deepEqual(paths, ["/unidades"]);
});

test("ordinary unit signup keeps its own payout and the branch mode still requires consent and store administration", async () => {
  const { submit, calls } = makeSubmission();
  await assert.rejects(submit({}), /\/unidades\?solicitada=1/);
  assert.equal(calls[0].name, "submit_unit_signup");
  assert.equal(calls[0].args.p_data.payout_pix_key, "informado@example.invalid");
  assert.match((await submit({ matrix_branch: "yes", terms: "" })).message, /aceite os termos/);
  assert.equal(calls.length, 1);
  const cashier = makeSubmission({ role: "store_staff" });
  assert.match((await cashier.submit({ matrix_branch: "yes" })).message, /responsável pela loja/);
  assert.deepEqual(cashier.calls, []);
});

test("a lost matrix authorization or missing Pix stays a visible form error", async () => {
  for (const [message, copy] of [
    ["matrix branch administrator required", /conta autorizada/], ["matrix branch payout unavailable", /Confira o Pix de recebimento/],
  ]) {
    const { submit, paths } = makeSubmission({ error: { message } });
    const result = await submit({ matrix_branch: "yes" });
    assert.match(result.message, copy);
    assert.equal(result.values.name, fields.name);
    assert.equal(Object.hasOwn(result.values, "payout_pix_key"), false);
    assert.deepEqual(paths, []);
  }
});

test("both review screens consume a masked projection of the active Pix account", () => {
  const { readMatrixBranchPayout } = loadTs("src/lib/store/matrix-branch-signup.ts", { zod: { z }, "./registration": registration });
  assert.deepEqual(readMatrixBranchPayout({ matrix_name: "Matriz QA", pix_mask: "••••test", pix_type: "EMAIL" }),
    { name: "Matriz QA", pixLabel: "E-mail · ••••test" });
  assert.deepEqual(readMatrixBranchPayout({ matrix_name: "Matriz QA", pix_mask: null, pix_type: null }),
    { name: "Matriz QA", pixLabel: null });
  assert.equal(readMatrixBranchPayout({ matrix_name: "Matriz QA", pix_mask: "qa-matriz@example.test", pix_type: "EMAIL" }), null);
  const read = file => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  assert.match(read("src/app/unidades/nova/page.tsx"), /branch \? client\.rpc\("matrix_branch_payout_preview"\) : null/);
  assert.match(read("src/app/operador/lojas/cadastros/[id]/page.tsx"), /request\.matrix_parent_store_id \? client\.rpc\("matrix_branch_payout_preview", \{ p_request_id: request\.id \}\)/);
  assert.match(read("src/components/store-registration-form.tsx"), /matrixBranch\.name\} · \$\{matrixBranch\.pix/);
});
