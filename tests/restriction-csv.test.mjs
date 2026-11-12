import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRestrictionCsv, restrictionDay } from '../src/lib/operator/restriction-csv.mjs';

test('parses lines with header, defaults, accents and semicolons inside the reason', () => {
  const { rows, errors } = parseRestrictionCsv('cpf;categoria;motivo;validade\r\n123.456.789-09;golpe;Golpe confirmado em 02/11;\n98765432100;Inadimplência;Dívida aberta; com acordo;31/12/2099\n11122233344;;Fraude no cadastro\n', '2026-11-12');
  assert.deepEqual(errors, []);
  assert.deepEqual(rows.map((row) => [row.cpf, row.category, row.expiresOn]), [['12345678909', 'golpe', null], ['98765432100', 'inadimplencia', '2099-12-31'], ['11122233344', 'outro', null]]);
  assert.equal(rows[1].reason, 'Dívida aberta; com acordo');
});

test('reports each invalid line with its number and keeps the valid ones', () => {
  const { rows, errors } = parseRestrictionCsv('123;golpe;motivo valido\n12345678909;xyz;motivo valido\n12345678909;golpe;abc\n12345678909;golpe;motivo valido;31/02/2099\n12345678909;golpe;motivo valido;01/01/2020\n12345678909;golpe;motivo valido\n12345678909;fraude;repetido ok', '2026-11-12');
  assert.deepEqual(errors.map((error) => error.line), [1, 2, 3, 4, 5, 7]);
  assert.deepEqual(rows.map((row) => row.line), [6]);
});

test('stops after the limit of data lines', () => {
  const text = Array.from({ length: 5 }, (_, index) => `${String(index).padStart(11, '0')};outro;motivo valido`).join('\n');
  const result = parseRestrictionCsv(text, '', 3);
  assert.equal(result.rows.length, 3);
  assert.equal(result.truncated, true);
});

test('restrictionDay accepts both formats and rejects impossible dates', () => {
  assert.equal(restrictionDay('28/01/2027'), '2027-01-28');
  assert.equal(restrictionDay('2027-01-28'), '2027-01-28');
  assert.equal(restrictionDay(''), null);
  assert.equal(restrictionDay('2027-02-30'), undefined);
});
