import assert from "node:assert/strict";
import test from "node:test";
import { formatCnpj, formatCpf, freshCnpj, freshCpf, isCnpj, isCpf, maskCpf, wrongDigit } from "./e2e/_ids.mjs";

test("e2e document helper agrees with known valid and invalid numbers", () => {
  for (const value of ["52998224725", "11144477735", "39053344705"]) assert.ok(isCpf(value), value);
  for (const value of ["11222333000181", "11444777000161", "12ABC34501DE35"]) assert.ok(isCnpj(value), value);
  for (const value of ["52998224726", "11111111111"]) assert.equal(isCpf(value), false, value);
  for (const value of ["11222333000180", "12ABC34501DE36"]) assert.equal(isCnpj(value), false, value);
});

test("e2e document helper generates fresh valid numbers", () => {
  for (let i = 0; i < 200; i++) {
    const cpf = freshCpf(), cnpj = freshCnpj(), alnum = freshCnpj({ alphanumeric: true });
    assert.ok(isCpf(cpf) && isCnpj(cnpj) && isCnpj(alnum), `${cpf} ${cnpj} ${alnum}`);
    assert.equal(isCpf(wrongDigit(cpf)), false);
    assert.equal(isCnpj(wrongDigit(alnum)), false);
  }
  assert.equal(formatCpf("52998224725"), "529.982.247-25");
  assert.equal(maskCpf("52998224725"), "529.***.***-25");
  assert.equal(formatCnpj("11444777000161"), "11.444.777/0001-61");
});
