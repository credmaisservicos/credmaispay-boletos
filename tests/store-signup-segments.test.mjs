import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { validCpf } from "../src/lib/validation/cpf.ts";
import { isValidCnpj, normalizeCnpj } from "../src/lib/validation/cnpj.ts";
import { isNicheKey, NICHES } from "../src/lib/store/niches.ts";

const source = readFileSync(new URL("../src/lib/store/registration.ts", import.meta.url), "utf8");
const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const registration = { exports: {} };
vm.runInNewContext(output, { module: registration, exports: registration.exports, require: name => ({ "@/lib/validation/cpf": { validCpf }, "@/lib/validation/cnpj": { isValidCnpj, normalizeCnpj } })[name] });
const { validateRegistration, STORE_SEGMENTS, STORE_SIGNUP_TARGETED_SEGMENTS, OPERATOR_CREATE_STORE_SEGMENTS } = registration.exports;

const commerce = {
  name: "Comércio Eduardo", person_type: "pj", cnpj: "11444777000161", legal_name: "Comércio Eduardo Ltda",
  segment: "outro", segment_other: "Comércio variado", responsible_name: "Eduardo Responsável", responsible_cpf: "52998224725",
  responsible_phone: "11999990000", responsible_email: "eduardo@example.invalid", phone: "1133330000",
  email: "eduardo@example.invalid", postal_code: "01001000", address_line: "Rua QA", address_number: "1",
  neighborhood: "Centro", city: "São Paulo", state: "SP",
};

test("commerce invitation supports the general retail segment while optics-only signup remains restricted", () => {
  assert.equal(validateRegistration(commerce, false, false).ok, true);
  assert.equal(validateRegistration(commerce, false, true).errors.segment, "No momento, o cadastro é exclusivo para óticas.");
  assert.notEqual(validateRegistration({ ...commerce, segment_other: "" }, false, false).errors.segment_other, undefined);
});

test("automotive stores can be registered by the operator and have matching catalog categories", () => {
  for (const [segment, label, kind, category] of [
    ["oficina", "Oficina mecânica", "service", "Revisão e manutenção"],
    ["pneus", "Loja de pneus", "product", "Pneus"],
  ]) {
    const values = { ...commerce, segment, segment_other: "" };
    assert.equal(STORE_SEGMENTS[segment], label);
    assert.equal(validateRegistration(values, true).data.segment, segment);
    assert.equal(validateRegistration(values, true).ok, true);
    assert.equal(validateRegistration(values, false, true).ok, false);
    assert.equal(isNicheKey(segment), true);
    assert.equal(NICHES[segment].kind, kind);
    assert.ok(NICHES[segment].categories.includes(category));
  }
  assert.ok(validateRegistration(commerce, true).errors.segment);
});

test("cellular stores can be created by the operator or onboarded through a signup invitation", () => {
  const values = { ...commerce, segment: "celulares", segment_other: "" };
  assert.equal(STORE_SEGMENTS.celulares, "Celulares e acessórios");
  assert.ok(STORE_SIGNUP_TARGETED_SEGMENTS.includes("celulares"));
  assert.ok(OPERATOR_CREATE_STORE_SEGMENTS.includes("celulares"));
  assert.equal(validateRegistration(values, true).ok, true);
  assert.equal(validateRegistration(values, false, false).ok, true);
});

test("every supported store segment is available to operator creation and targeted invitations", () => {
  const inviteSegments = Object.keys(STORE_SEGMENTS).filter(segment => segment !== "otica" && segment !== "outro");
  assert.deepEqual([...OPERATOR_CREATE_STORE_SEGMENTS], Object.keys(STORE_SEGMENTS));
  assert.deepEqual([...STORE_SIGNUP_TARGETED_SEGMENTS], inviteSegments);
  for (const segment of Object.keys(STORE_SEGMENTS)) {
    const values = { ...commerce, segment, segment_other: segment === "outro" ? "Loja especializada" : "" };
    assert.equal(validateRegistration(values, true).ok, true, `operator creation: ${segment}`);
  }
  assert.equal(validateRegistration({ ...commerce, segment: "colchoes", segment_other: "" }, false, true).ok, false);
});
