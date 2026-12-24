import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { renderToStaticMarkup } from 'react-dom/server';
import * as fieldRules from '../src/lib/customer-field-modules.mjs';
import * as filters from '../src/lib/commercial-alerts.mjs';
import * as fieldReceipt from '../src/lib/security/field-receipt.mjs';
import { loadTs } from './_ts-module.mjs';
import { readSource } from "./_source.mjs";

const require = createRequire(import.meta.url);
const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const form = values => { const data = new FormData(); for (const [key, value] of Object.entries(values)) data.set(key, String(value)); return data; };
const cases = [
  { action: 'saveOpportunity', path: '/rua/oportunidades', rpc: 'field_save_opportunity', values: { id: ID, owner_id: OTHER, full_name: 'Ana Cliente', phone: '(11) 99999-0000', store_slug: 'centro', interest: '  Sofá da sala  ', stage: 'interested', return_on: '2026-12-01', notes: '  Prefere contato à tarde.\nNão ligar cedo.  ' }, invalid: { phone: '123' } },
  { action: 'logFieldContact', path: '/rua/agenda', rpc: 'field_log_contact', values: { id: ID, kind: 'message', result: '  Enviar catálogo\nna próxima semana.  ', return_on: '2026-12-02' }, invalid: { return_on: '2026-02-31' } },
  { action: 'saveFieldGoal', path: '/rua/metas', rpc: 'field_save_goal_targets', values: { seller_id: OTHER, month: '2026-08', visits: '12', opportunities: '15', conversions: '4', sales_target: '2.500,99', max_delinquency: '3,25' }, invalid: { conversions: '1.5' } },
];
function harness({ denied = false, rpcError = null, rpcThrows = false } = {}) {
  const calls = [], roles = [], invalidated = [];
  const imports = {
    'next/cache': { revalidatePath: path => invalidated.push(path) },
    'next/headers': { cookies: async () => ({ set() {} }) },
    '@/lib/security/field-receipt.mjs': fieldReceipt,
    'next/navigation': { redirect: path => { throw new Error(`REDIRECT ${path}`); } },
    '@/lib/auth/access': { requireRole: async allowed => { roles.push([...allowed]); if (denied) throw new Error('access denied'); return { user: { id: ID }, client: { rpc: async (name, args) => { calls.push({ name, args }); if (rpcThrows) throw new Error('network unavailable'); return { error: rpcError }; } } }; } },
    '@/lib/customer/session': {}, '@/lib/ui/money': loadTs('src/lib/ui/money.ts'),
    '@/lib/billing/buyer-company': {},
    '@/lib/customer-field-modules.mjs': fieldRules,
    '@/lib/commercial-alerts.mjs': filters,
  };
  const source = readSource(new URL('../src/app/actions/customer-field-modules.ts', import.meta.url));
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { URL, URLSearchParams, module, exports: module.exports, require: name => imports[name] ?? require(name) });
  return { actions: module.exports, calls, roles, invalidated };
}

for (const scenario of cases) {
  test(`${scenario.action}: erro de validação conserva valores e não grava`, async () => {
    const h = harness();
    const values = { ...scenario.values, ...scenario.invalid };
    const state = await h.actions[scenario.action]({}, form({ ...values, return_to: `${scenario.path}?q=Ana&pagina=3`, injected: 'não devolver' }));
    assert.ok(state.message);
    assert.deepEqual({ ...state.values }, values);
    assert.equal(h.calls.length, 0);
    assert.deepEqual(h.roles, [['field_agent']]);
  });
  test(`${scenario.action}: falha de RPC devolve os campos digitados sem redirecionar`, async () => {
    const h = harness({ rpcError: { code: 'denied' } });
    const state = await h.actions[scenario.action]({}, form(scenario.values));
    assert.ok(state.message);
    assert.deepEqual({ ...state.values }, scenario.values);
    assert.equal(h.calls[0].name, scenario.rpc);
    assert.equal(h.invalidated.length, 0);
  });
  test(`${scenario.action}: perfil negado nunca alcança RPC`, async () => {
    const h = harness({ denied: true });
    await assert.rejects(h.actions[scenario.action]({}, form(scenario.values)), /access denied/);
    assert.equal(h.calls.length, 0);
  });
  test(`${scenario.action}: exceção de rede preserva texto e não invalida páginas`, async () => {
    const h = harness({ rpcThrows: true });
    const state = await h.actions[scenario.action]({}, form(scenario.values));
    assert.deepEqual({ ...state.values }, scenario.values);
    assert.ok(state.message);
    assert.equal(h.invalidated.length, 0);
  });
}

test('sucesso mantém busca, página, responsável, foco e histórico normalizados', async () => {
  for (const scenario of cases.slice(0, 2)) {
    const h = harness();
    const return_to = `${scenario.path}?q=Ana+Cliente&pagina=3&responsavel=${OTHER}&foco=${ID}&historico=2&etapa=interested&retorno=today&ate=2026-12-31&injected=ignore`;
    await assert.rejects(h.actions[scenario.action]({}, form({ ...scenario.values, return_to })), error => {
      assert.match(error.message, /^REDIRECT /);
      const url = new URL(error.message.slice(9), 'https://local.test');
      assert.equal(url.pathname, scenario.path);
      assert.deepEqual(Object.fromEntries(url.searchParams), { q: 'Ana Cliente', etapa: 'interested', responsavel: OTHER, retorno: 'today', ate: '2026-12-31', foco: ID, pagina: '3', historico: '2', salvo: '1' });
      return true;
    });
  }
});
test('destino externo, rota de outro painel e rota codificada não viram redirecionamento', async () => {
  const scenario = cases[0];
  for (const return_to of ['https://evil.test/rua/oportunidades?q=x', '//evil.test/rua/oportunidades', '/operador?pagina=9', '/rua/%6fportunidades?pagina=9', '/rua/agenda?pagina=9']) {
    const h = harness();
    await assert.rejects(h.actions.saveOpportunity({}, form({ ...scenario.values, return_to })), /^Error: REDIRECT \/rua\/oportunidades\?salvo=1$/);
  }
});
test('metas volta ao mês validado enviado, ignorando mês e destino forjados no retorno', async () => {
  const h = harness();
  await assert.rejects(h.actions.saveFieldGoal({}, form({ ...cases[2].values, return_to: '/operador?mes=2026-11' })), /^Error: REDIRECT \/rua\/metas\?mes=2026-08&salvo=1$/);
  assert.equal(h.calls[0].args.p_month, '2026-08-01');
  assert.equal(h.calls[0].args.p_sales_target_cents, 250099);
  assert.equal(h.calls[0].args.p_max_delinquency_bps, 325);
});

test('metas diferencia teto de 0%, meta vazia e percentuais fora da faixa', async () => {
  const h = harness();
  const values = { ...cases[2].values, sales_target: '', max_delinquency: '0' };
  await assert.rejects(h.actions.saveFieldGoal({}, form(values)), /REDIRECT/);
  assert.equal(h.calls[0].args.p_sales_target_cents, null);
  assert.equal(h.calls[0].args.p_max_delinquency_bps, 0);
  const invalid = await h.actions.saveFieldGoal({}, form({ ...values, max_delinquency: '100,01' }));
  assert.ok(invalid.message);
  assert.equal(h.calls.length, 1);
});

function formMarkup(component, state, props) {
  const output = ts.transpileModule(readFileSync(new URL('../src/app/rua/field-forms.tsx', import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, require: name => name === 'react' ? { useActionState: () => [state, () => {}, false] } : name === '@/app/actions/customer-field-modules' ? {} : require(name) });
  return renderToStaticMarkup(module.exports[component](props));
}
test('formulários renderizam valores retornados pelo servidor e preservam destino e mês', () => {
  const opportunity = formMarkup('OpportunityFields', { message: 'Confira o telefone', values: { ...cases[0].values, phone: '123' } }, { me: { id: ID, kind: 'coordinator' }, members: [{ id: OTHER, name: 'Vendedor' }], stores: [{ slug: 'centro', name: 'Centro' }], stages: { interested: 'Tem interesse' }, returnTo: '/rua/oportunidades?q=Ana&pagina=3' });
  assert.match(opportunity, /role="alert">Confira o telefone/);
  assert.match(opportunity, /name="phone"[^>]*value="123"/);
  assert.match(opportunity, /  Prefere contato à tarde\.\nNão ligar cedo\.  <\/textarea>/);
  assert.match(opportunity, /name="return_to"[^>]*value="\/rua\/oportunidades\?q=Ana&amp;pagina=3"/);
  assert.match(opportunity, new RegExp(`<option value="${OTHER}" selected="">`));
  const contact = formMarkup('FieldContactForm', { values: cases[1].values }, { item: { id: ID, return_on: '2027-01-01' }, returnTo: '/rua/agenda?pagina=2' });
  assert.match(contact, /  Enviar catálogo\nna próxima semana\.  <\/textarea>/);
  assert.match(contact, /value="message" selected=""/);
  assert.match(contact, /name="return_on"[^>]*value="2026-12-02"/);
  const goal = formMarkup('FieldGoalForm', { values: { visits: '21', opportunities: '19', conversions: '1.5' } }, { goal: { seller_id: OTHER, visits: 0, opportunities: 0, conversions: 0 }, month: '2026-08' });
  assert.match(goal, /name="visits"[^>]*value="21"/);
  assert.match(goal, /name="conversions"[^>]*value="1\.5"/);
  assert.match(goal, /name="month"[^>]*value="2026-08"/);
});
