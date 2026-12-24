import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as documentRef from '../src/lib/security/document-ref.mjs';
import * as activeUnit from '../src/lib/store/active-unit.mjs';
import { readSource } from "./_source.mjs";

function load(file, imports = {}) {
  const module = { exports: {} };
  const source = readFileSync(new URL(file, import.meta.url), "utf8"); // raw: compiled
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText,
    { module, exports: module.exports, URL, URLSearchParams, Response, Request, require: name => {
      if (name in imports) return imports[name];
      throw Error(`Unexpected dependency ${name}`);
    } });
  return module.exports;
}

const csv = load('../src/lib/csv.ts', { 'server-only': {} });
const list = load('../src/lib/operator/application-list.ts');
const row = (over) => ({ id: 'a1', protocol: 'P-1', status: 'submitted', store_id: 's1', customer_id: 'c1', proposed_sale_amount_cents: 150000, proposed_installment_count: 3, proposed_installment_cents: 50000, proposed_payment_frequency: 'monthly', submitted_at: '2026-11-01T12:00:00Z', created_at: '2026-11-01T12:00:00Z', ...over });

const queries = load('../src/lib/queries/applications.ts', { 'server-only': {}, '@/lib/queries/batch': {} });

function route(role, rows, asked, result) {
  const client = { rpc: async (name, args) => {
    if (name === 'record_data_export') return { data: true, error: null };
    assert.equal(name, 'application_request_list');
    asked.push(args);
    const items = rows.filter(row => !args.p_statuses || args.p_statuses.includes(row.status)).map(row => ({
      ...row, customer_name: '=HYPERLINK("x")', cpf: '12345678909', store_name: 'Loja A',
      assigned_to: row.id === 'a1' ? 'u1' : null, analyst_name: '+Ana',
    }));
    return { data: result ?? { items, count: items.length }, error: null };
  } };
  return load('../src/app/operador/solicitacoes/exportar/route.ts', {
    '@/lib/auth/access': { getAccessContext: async () => role ? { client, membership: { active: true, role: role.kind, operator_role: role.operator } } : null },
    '@/lib/billing/payment-terms': { frequencyLabel: (value) => value },
    '@/lib/csv': csv,
    '@/lib/operator/application-list': list,
    '@/lib/operator/permissions': load('../src/lib/operator/permissions.ts'),
    '@/lib/queries/applications': queries,
    '@/lib/store/active-unit.mjs': activeUnit,
    '@/lib/security/document-ref.mjs': documentRef,
    '@/lib/ui/labels': { APPLICATION_STATUS_LABELS: { submitted: 'Enviada' }, formatCpf: (value) => value },
  }).GET;
}

test('export is denied to finance operators, store users and anonymous callers', async () => {
  for (const role of [{ kind: 'operator', operator: 'finance' }, { kind: 'store_admin' }, null]) {
    const asked = [];
    const response = await route(role, [row()], asked)(new Request('https://x.test/operador/solicitacoes/exportar'));
    assert.equal(response.status, 403);
    assert.equal(asked.length, 0);
  }
});

test('export neutralizes spreadsheet formulas and applies the page filter', async () => {
  const asked = [];
  const rows = [row(), row({ id: 'a2', status: 'approved' })];
  const response = await route({ kind: 'operator', operator: 'analyst' }, rows, asked)(new Request('https://x.test/operador/solicitacoes/exportar?filtro=abertas&loja=not-a-uuid&q=Loja+A'));
  assert.equal(response.status, 200);
  assert.equal(asked[0].p_export, true);
  assert.equal(asked[0].p_operator, true);
  assert.equal(asked[0].p_store_id, null);
  assert.equal(asked[0].p_query, 'Loja A');
  assert.deepEqual(Array.from(asked[0].p_statuses), ['submitted', 'in_review', 'needs_information']);
  const lines = (await response.text()).replace(/^﻿/, '').split('\r\n');
  assert.equal(lines.length, 2);
  assert.match(lines[1], /^P-1;"'=HYPERLINK\(""x""\)";/);
  assert.ok(lines[1].includes(';\'+Ana;'));
});

test('operator export rejects a partial result instead of returning a truncated CSV', async () => {
  const get = route({ kind: 'operator', operator: 'analyst' }, [], [], { items: [row()], count: 5001 });
  const response = await get(new Request('https://x.test/operador/solicitacoes/exportar'));
  assert.equal(response.status, 422);
  assert.match(await response.text(), /filtr/i);
  assert.equal(response.headers.get('content-disposition'), null);
});
