import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const { signupPayoutMatchesDocument, validatePayoutPix } = loadTs("src/lib/store/registration.ts", {
  "@/lib/validation/cpf": loadTs("src/lib/validation/cpf.ts"),
  "@/lib/validation/cnpj": loadTs("src/lib/validation/cnpj.ts"),
});

test("signup Pix activates only a document key belonging to that legal person", () => {
  const company = { person_type: "pj", cnpj: "00.000.000/0001-91", responsible_cpf: "529.982.247-25" };
  assert.equal(signupPayoutMatchesDocument(company, { payout_pix_key_type: "CNPJ", payout_pix_key: "00000000000191" }), true);
  assert.equal(signupPayoutMatchesDocument(company, { payout_pix_key_type: "CNPJ", payout_pix_key: "11222333000181" }), false);
  assert.equal(signupPayoutMatchesDocument(company, { payout_pix_key_type: "CPF", payout_pix_key: "52998224725" }), false);
  assert.equal(signupPayoutMatchesDocument(company, { payout_pix_key_type: "CPF", payout_pix_key: "52998224725" }, true), true);
  assert.equal(signupPayoutMatchesDocument(company, { payout_pix_key_type: "EMAIL", payout_pix_key: "loja@example.invalid" }), false);

  const individual = { person_type: "pf", owner_cpf: "529.982.247-25" };
  assert.equal(signupPayoutMatchesDocument(individual, { payout_pix_key_type: "CPF", payout_pix_key: "52998224725" }), true);
  assert.equal(signupPayoutMatchesDocument(individual, { payout_pix_key_type: "CPF", payout_pix_key: "11144477735" }), false);
  assert.equal(signupPayoutMatchesDocument({}, { payout_pix_key_type: "CPF", payout_pix_key: "52998224725" }), false);
});

test("normalize an alphanumeric CNPJ without dropping its letters", () => {
  assert.equal(validatePayoutPix({ payout_pix_key_type: "CNPJ", payout_pix_key: "12.ABC.345/01DE-35" }).data?.payout_pix_key, "12ABC34501DE35");
});

test("external ownership stays pending for a partial document, a different holder, or a provider error", async () => {
  let response = { owner: { cpfCnpj: "***.982.247-**" } };
  let failure = false;
  const requests = [];
  const { verifyExternalSignupPixOwner } = loadTs("src/lib/bank/store-signup-pix.ts", {
    "./asaas-api": {
      getBankConfig: () => ({ environment: "sandbox" }),
      asaasRequest: async (_config, path) => {
        requests.push(path);
        if (failure) throw new Error("Unavailable");
        return response;
      },
    },
    "@/lib/validation/cnpj": loadTs("src/lib/validation/cnpj.ts"),
  });
  const check = () => verifyExternalSignupPixOwner("loja+teste@example.invalid", "EMAIL", ["52998224725"]);
  assert.equal(await check(), false);
  response = { owner: { cpfCnpj: "11144477735" } };
  assert.equal(await check(), false);
  response = { owner: { cpfCnpj: "529.982.247-25" } };
  assert.equal(await check(), true);
  failure = true;
  assert.equal(await check(), false);
  assert.deepEqual(new Set(requests), new Set(["/pix/addressKeys/external?type=EMAIL&key=loja%2Bteste%40example.invalid"]));
});
