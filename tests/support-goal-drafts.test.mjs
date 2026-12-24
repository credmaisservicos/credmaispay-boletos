import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import { parseMoneyCents } from '../src/lib/ui/money.ts';
import * as search from '../src/lib/ui/search-params.mjs';
import { readSource } from "./_source.mjs";

const require = createRequire(import.meta.url);
const USER = '11111111-1111-4111-8111-111111111111', STORE = '22222222-2222-4222-8222-222222222222', ID = '33333333-3333-4333-8333-333333333333';
const month = `${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()).slice(0, 7)}-01`;
const form = values => { const data = new FormData(); for (const [key, value] of Object.entries(values)) data.set(key, value); return data; };
function load(path, imports = {}) {
  const module = { exports: {} };
  const js = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', js)(name => imports[name] ?? (name.startsWith('@/') ? {} : require(name)), module, module.exports);
  return module.exports;
}
const listFilters = load('../src/lib/store/list-filters.ts', { '../ui/search-params.mjs': search });
const performance = load('../src/lib/store/performance-filters.ts', { '@/lib/ui/search-params.mjs': search, '@/lib/store/list-filters': listFilters });
function harness({ role = 'store_admin', error = null, network = false, existing = true } = {}) {
  const calls = [], writes = [], filters = [];
  let table = '', writing = false;
  const query = {
    select() { return this; }, eq(...args) { filters.push(args); return this; }, is(...args) { filters.push(args); return this; },
    update(value) { writes.push(['update', value]); writing = true; return this; }, insert(value) { writes.push(['insert', value]); writing = true; return this; },
    async maybeSingle() { if (network) throw Error('offline'); return { error, data: table === 'user_memberships' ? { user_id: USER, role: 'store_staff' } : writing || existing ? { id: ID } : null }; }, async single() { return this.maybeSingle(); },
  };
  const context = role ? { membership: { role, store_id: STORE, active: true }, user: { id: USER }, client: { from(name) { table = name; writing = false; return query; }, async rpc(name, args) { calls.push([name, args]); if (network) throw Error('offline'); return { data: ID, error }; } } } : null;
  const imports = {
    'next/cache': { revalidatePath() {} }, 'next/navigation': { redirect: path => { throw Error(`REDIRECT ${path}`); }, unstable_rethrow: error => { if (error.message.startsWith('REDIRECT ')) throw error; } },
    '@/lib/auth/access': { getAccessContext: async () => context }, '@/lib/ui/money': { parseMoneyCents }, '@/lib/store/performance-filters': performance, '@/lib/store/list-filters': listFilters,
  };
  if (readSource(new URL('../src/app/actions/operations.ts', import.meta.url)).includes('@/lib/support-form-state')) imports['@/lib/support-form-state'] = load('../src/lib/support-form-state.ts', { '@/lib/ui/search-params.mjs': search, '@/lib/store/list-filters': listFilters });
  imports['@/lib/store/form-state'] = { storeFormValues: (data, keys) => Object.fromEntries(keys.map(key => [key, String(data.get(key) ?? '')])) };
  return { ...load('../src/app/actions/operations.ts', imports), ...load('../src/app/actions/store-tools.ts', imports), calls, writes, filters };
}
const support = { subject: '  Meu chamado  ', body: ' Mensagem longa '.repeat(250), application_id: '', store_id: '', return_query: 'filtro=todos&q=repasse&pagina=3&redirect=https://evil.test' };
test('novo chamado e resposta preservam todo texto em erro de validação/RPC/rede', async () => {
  for (const mode of [{ error: { code: 'failed' } }, { network: true }]) {
    const h = harness(mode);
    const opened = await h.openSupportTicket({}, form(support));
    assert.equal(opened.values.body, support.body);
    assert.equal(opened.values.subject, support.subject);
    const replied = await h.replySupportTicket({}, form({ ticket_id: ID, body: support.body, mensagens: '2' }));
    assert.equal(replied.values.body, support.body);
    assert.ok(replied.message);
  }
  const h = harness();
  assert.ok((await h.openSupportTicket({}, form({ ...support, subject: 'x' }))).message);
  assert.equal(h.calls.length, 0);
});
test('suporte nega identidade ausente ou equipe rua sem chamar RPC', async () => {
  for (const role of [null, 'field_agent']) {
    const h = harness({ role });
    await assert.rejects(h.openSupportTicket({}, form(support)), /REDIRECT \/acesso-negado/);
    await assert.rejects(h.replySupportTicket({}, form({ ticket_id: ID, body: 'Texto' })), /REDIRECT \/acesso-negado/);
    assert.equal(h.calls.length, 0);
  }
});
test('suporte preserva contexto permitido em sucesso sem aceitar destino externo', async () => {
  const h = harness();
  await assert.rejects(h.openSupportTicket({}, form(support)), error => {
    const url = new URL(error.message.slice(9), 'https://local.test');
    assert.equal(url.pathname, `/loja/suporte/${ID}`);
    const context = new URLSearchParams(url.searchParams.get('retorno'));
    assert.equal(context.get('pagina'), '3'); assert.equal(context.get('q'), 'repasse'); assert.equal(context.has('redirect'), false);
    return true;
  });
});
test('meta mantém valor digitado no erro e usa apenas UPDATE target_cents com filtros da loja', async () => {
  const values = { target: '1.234,56', month, periodo: '90', q: 'Ana', ordem: 'nome', pagina: '3' };
  for (const mode of [{ error: { code: 'failed' } }, { network: true }]) {
    const state = await harness(mode).saveGoal({}, form(values));
    assert.equal(state.values.target, values.target); assert.equal(state.values.month, month); assert.ok(state.message);
  }
  const h = harness();
  await assert.rejects(h.saveGoal({}, form(values)), /REDIRECT \/loja\/desempenho\?periodo=90&q=Ana&ordem=nome&pagina=3&meta=1/);
  assert.deepEqual(h.writes, [['update', { target_cents: 123456 }]]);
  assert.ok(h.filters.some(([key, value]) => key === 'store_id' && value === STORE));
});
test('meta nega funcionário e bloqueia competência vencida ou valor inválido sem escrever', async () => {
  const denied = harness({ role: 'store_staff' });
  await assert.rejects(denied.saveGoal({}, form({ target: '100', month })), /REDIRECT \/acesso-negado/);
  assert.equal(denied.writes.length, 0);
  for (const values of [{ target: '100', month: '2000-01-01' }, { target: 'errado', month }]) {
    const h = harness(); const state = await h.saveGoal({}, form(values)); assert.ok(state.message); assert.equal(h.writes.length, 0);
  }
});
test('nova meta insere identidade nativa e jamais faz upsert', async () => {
  const h = harness({ existing: false });
  await assert.rejects(h.saveGoal({}, form({ target: '100', month, store_id: ID, created_by: ID })), /REDIRECT \/loja\/desempenho\?meta=1/);
  assert.deepEqual(h.writes, [['insert', { store_id: STORE, month, user_id: null, target_cents: 10000, created_by: USER }]]);
});
function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...nodes(tree.props?.children)];
}
test('cliente preserva rascunho em falha de transporte e relança navegação nativa', async () => {
  let reducer, sentinel = 'offline';
  const state = { message: 'Falha', values: { subject: 'Assunto digitado', body: support.body, store_id: STORE, target: '9.999,90' } };
  const fail = async () => { throw Error(sentinel); };
  const snapshots = load('../src/lib/support-form-state.ts', { '@/lib/ui/search-params.mjs': search, '@/lib/store/list-filters': listFilters });
  const imports = {
    react: { useActionState(fn) { reducer = fn; return [state, 'action', false]; } },
    'next/navigation': { unstable_rethrow(error) { if (error.message === 'NEXT_REDIRECT') throw error; } },
    '@/app/actions/operations': { openSupportTicket: fail, replySupportTicket: fail }, '@/lib/support-form-state': snapshots,
    '@/app/actions/store-tools': { saveGoal: fail }, '@/lib/store/form-state': { storeFormValues: (data, keys) => Object.fromEntries(keys.map(key => [key, String(data.get(key) ?? '')])) },
  };
  const forms = load('../src/components/support-forms.tsx', imports);
  const props = { draftKey: `${USER}:${STORE}:new`, operator: true, stores: [{ id: STORE, name: 'Loja' }], returnQuery: 'filtro=todos&pagina=3' };
  const wrapper = forms.SupportTicketForm(props);
  assert.equal(wrapper.key, props.draftKey);
  assert.notEqual(forms.SupportTicketForm({ ...props, draftKey: `${ID}:${STORE}:new` }).key, wrapper.key);
  const ticket = nodes(wrapper.type(wrapper.props));
  assert.equal(ticket.find(node => node.props?.name === 'body').props.defaultValue, support.body);
  assert.equal(ticket.find(node => node.props?.name === 'subject').props.defaultValue, 'Assunto digitado');
  assert.equal(ticket.find(node => node.props?.name === 'store_id').props.defaultValue, STORE);
  const offline = await reducer({}, form(support));
  assert.equal(offline.values.body, support.body); assert.ok(offline.message);
  sentinel = 'NEXT_REDIRECT';
  await assert.rejects(reducer({}, form(support)), /NEXT_REDIRECT/);
  sentinel = 'offline';
  const replyWrapper = forms.SupportReplyForm({ draftKey: `${USER}:${STORE}:${ID}:2`, ticketId: ID, closed: false, operator: true, replies: [], returnQuery: '', messagePage: 2 });
  const reply = nodes(replyWrapper.type(replyWrapper.props));
  assert.equal(reply.find(node => node.props?.name === 'body').props.defaultValue, support.body);
  assert.equal(reply.find(node => node.props?.name === 'mensagens').props.value, 2);
  assert.equal((await reducer({}, form({ body: support.body }))).values.body, support.body);
  const { StoreGoalForm } = load('../src/app/loja/desempenho/goal-form.tsx', imports);
  const goalProps = { draftKey: `${USER}:${STORE}:loja:${month}`, userId: null, month, monthLabel: month, target: '', returnFields: { periodo: '90' } };
  const goalWrapper = StoreGoalForm(goalProps), goal = nodes(goalWrapper.type(goalWrapper.props));
  assert.equal(goal.find(node => node.props?.name === 'target').props.defaultValue, '9.999,90');
  assert.notEqual(StoreGoalForm({ ...goalProps, draftKey: `${USER}:${STORE}:loja:2000-01-01` }).key, goalWrapper.key);
  assert.equal((await reducer({}, form({ target: '9.999,90', month }))).values.target, '9.999,90');
  sentinel = 'NEXT_REDIRECT';
  await assert.rejects(reducer({}, form({ target: '100', month })), /NEXT_REDIRECT/);
});
test('resposta bem sucedida conserva página da conversa e retorno sanitizado', async () => {
  const h = harness();
  await assert.rejects(h.replySupportTicket({}, form({ ticket_id: ID, body: 'Resposta real', mensagens: '2', return_query: 'filtro=todos&q=repasse&pagina=3&redirect=https://evil.test' })), error => {
    const url = new URL(error.message.slice(9), 'https://local.test');
    assert.equal(url.pathname, `/loja/suporte/${ID}`); assert.equal(url.searchParams.get('mensagens'), '2');
    const context = new URLSearchParams(url.searchParams.get('retorno')); assert.equal(context.get('pagina'), '3'); assert.equal(context.has('redirect'), false);
    return true;
  });
});
test('retorno ao chamado preserva triagem e impede filtros do operador na loja', async () => {
  const query = 'filtro=responder&categoria=mensalidade&responsavel=comigo&prioridade=alta&q=repasse&pagina=2';
  const h = harness({ role: 'operator' });
  await assert.rejects(h.replySupportTicket({}, form({ticket_id: ID, body: 'Pode enviar o comprovante?', solicitar_resposta: '1', return_query: query})), error => {
    const url = new URL(error.message.slice(9), 'https://local.test');
    const back = new URLSearchParams(url.searchParams.get('retorno'));
    assert.equal(back.get('filtro'), 'responder');
    assert.equal(back.get('categoria'), 'mensalidade');
    assert.equal(back.get('responsavel'), 'comigo');
    assert.equal(back.get('prioridade'), 'alta');
    return true;
  });
  assert.equal(h.calls[0][1].p_request_reply, true);
  const store = harness();
  await assert.rejects(store.replySupportTicket({}, form({ticket_id: ID, body: 'Segue o comprovante', solicitar_resposta: '1', return_query: query})), error => {
    const back = new URLSearchParams(new URL(error.message.slice(9), 'https://local.test').searchParams.get('retorno'));
    assert.equal(back.has('responsavel'), false);
    assert.equal(back.has('prioridade'), false);
    return true;
  });
  assert.equal(store.calls[0][1].p_request_reply, false);
});

test("ticket control actions preserve the queue and reject operator controls from the store", async () => {
  const store = harness();
  await assert.rejects(store.manageSupportCase(form({ticket_id: ID, operation: "pausar_24h"})), /REDIRECT .*erro=permissao/);
  assert.equal(store.calls.length, 0);
  const operator = harness({ role: "operator" });
  await assert.rejects(operator.manageSupportCase(form({ticket_id: ID, operation: "pausar_1h", return_query: "filtro=pausados"})), error => {
    const redirect = new URL(error.message.slice(9), "https://local.test");
    assert.equal(new URLSearchParams(redirect.searchParams.get("retorno")).get("filtro"), "pausados");
    return true;
  });
  assert.equal(operator.calls[0][0], "manage_support_case");
});
