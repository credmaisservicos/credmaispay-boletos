import assert from "node:assert/strict";
import test from "node:test";
import { customerFieldError } from "../src/lib/ui/field-checks.ts";
import { viaCepAddress } from "../src/lib/ui/cep.ts";

test("inline CPF check uses the check digits and waits for something typed", () => {
  assert.equal(customerFieldError("cpf", ""), "");
  assert.equal(customerFieldError("cpf", "529.982.247-25"), "");
  assert.match(customerFieldError("cpf", "529.982.247-24"), /inválido/);
  assert.match(customerFieldError("cpf", "111.111.111-11"), /inválido/);
  assert.match(customerFieldError("cpf", "529.982"), /11 números/);
});

test("inline phone check needs a DDD and a mobile starting with 9", () => {
  assert.equal(customerFieldError("phone", "(11) 98765-4321"), "");
  assert.notEqual(customerFieldError("phone", "(11) 88765-4321"), "");
  assert.notEqual(customerFieldError("phone", "(05) 98765-4321"), "");
  assert.notEqual(customerFieldError("phone", "98765-4321"), "");
});

test("inline CEP check accepts exactly 8 digits", () => {
  assert.equal(customerFieldError("postal_code", "01310-100"), "");
  assert.notEqual(customerFieldError("postal_code", "01310-10"), "");
});

test("ViaCEP answers map to address fields; unknown CEPs and odd bodies map to nothing", () => {
  assert.deepEqual(viaCepAddress({ cep: "01310-100", logradouro: "Avenida Paulista", bairro: "Bela Vista", localidade: "São Paulo", uf: "sp" }),
    { street: "Avenida Paulista", neighborhood: "Bela Vista", city: "São Paulo", state: "SP" });
  assert.deepEqual(viaCepAddress({ logradouro: "", bairro: " ", localidade: "Cidade", uf: "MG" }), { street: undefined, neighborhood: undefined, city: "Cidade", state: "MG" });
  assert.equal(viaCepAddress({ erro: true }), null);
  assert.equal(viaCepAddress({ erro: "true" }), null);
  assert.equal(viaCepAddress(null), null);
  assert.equal(viaCepAddress("texto"), null);
});
