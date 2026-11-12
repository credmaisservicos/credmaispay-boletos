import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(file, imports = {}) {
  const module = { exports: {} };
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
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

function route(role, rows, asked) {
  return load('../src/app/operador/solicitacoes/exportar/route.ts', {
    '@/lib/auth/access': { getAccessContext: async () => role ? { client: {}, membership: { active: true, role: role.kind, operator_role: role.operator } } : null },
    '@/lib/billing/payment-terms': { frequencyLabel: (value) => value },
    '@/lib/csv': csv,
    '@/lib/operator/application-list': list,
    '@/lib/operator/permissions': load('../src/lib/operator/permissions.ts'),
    '@/lib/queries/applications': { loadApplicationRows: async (_client, options) => { asked.push(options); return { rows, customers: new Map([['c1', '=HYPERLINK("x")']]), customerCpfs: new Map([['c1', '12345678909']]), stores: new Map([['s1', 'Loja A']]), error: null }; } },
    '@/lib/queries/batch': { selectByIds: async (_client, table) => ({ data: table === 'application_assignments' ? [{ application_id: 'a1', user_id: 'u1' }] : [{ user_id: 'u1', display_name: '+Ana' }], error: null }) },
    '@/lib/ui/search-params.mjs': { queryText: (value) => typeof value === 'string' ? value.trim().slice(0, 100) : '' },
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
  const response = await route({ kind: 'operator', operator: 'analyst' }, rows, asked)(new Request('https://x.test/operador/solicitacoes/exportar?filtro=abertas&loja=not-a-uuid'));
  assert.equal(response.status, 200);
  assert.equal(asked[0].limit, 5000);
  assert.equal(asked[0].storeId, undefined);
  const lines = (await response.text()).replace(/^﻿/, '').split('\r\n');
  assert.equal(lines.length, 2);
  assert.match(lines[1], /^P-1;"'=HYPERLINK\(""x""\)";/);
  assert.ok(lines[1].includes(';\'+Ana;'));
});
