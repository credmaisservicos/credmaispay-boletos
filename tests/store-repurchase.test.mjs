import assert from 'node:assert/strict';
import test from 'node:test';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadTs } from './_ts-module.mjs';
import { queryText } from '../src/lib/ui/search-params.mjs';
import * as documentRef from '../src/lib/security/document-ref.mjs';
import { z } from 'zod';

test('recompra aplica os mesmos filtros de contato, pagamento e busca no CSV e na lista', () => {
  const { repurchaseFilters, repurchaseRows, repurchaseQuery } = loadTs('src/lib/store/repurchase.ts', { './list-filters': { storeQueryText: queryText } });
  const base = { phone: '11999990000', purchases: 1, total: 2, open_cents: 5000, last_sale_at: '2026-09-03' };
  const rows = [
    { ...base, customer_id: 'first', full_name: 'Pessoa José QA', paid: 2, contacted_at: '2026-09-10' },
    { ...base, customer_id: 'second', full_name: 'Pessoa Joana QA', paid: 1, contacted_at: null },
  ];
  const filters = repurchaseFilters({ q: 'jose', filtro: 'quitados', contato: 'registrado', ordem: 'nome', pagina: '9', unidade: 'other' });
  assert.deepEqual(repurchaseRows(rows, filters).map(row => row.customer_id), ['first']);
  assert.equal(repurchaseQuery(filters).toString(), 'q=jose&filtro=quitados&ordem=nome&contato=registrado');
  assert.deepEqual(repurchaseRows(rows, repurchaseFilters({ contato: 'pendente' })).map(row => row.customer_id), ['second']);
  assert.equal(repurchaseFilters({ contato: 'inventado' }).contact, '');
});

test('CSV da recompra exige autorização e auditoria e omite CPF e telefone', async () => {
  let authorized = false;
  let auditAvailable = true;
  const calls = [];
  const helper = loadTs('src/lib/store/repurchase.ts', { './list-filters': { storeQueryText: queryText } });
  const { GET } = loadTs('src/app/loja/recompra/exportar/route.ts', {
    '@/lib/auth/access': { getAccessContext: async () => ({ membership: { active: true, role: 'store_staff', store_id: 'unit' }, unit: { needsChoice: false }, client: {
      async rpc(name, args) {
        calls.push({ name, args });
        if (name === 'store_billing_block') return { data: false };
        if (name === 'record_data_export') return { data: auditAvailable };
        return { data: [{ customer_id: 'secret_id', full_name: 'Pessoa QA', phone: 'TELEFONE_QA', cpf: 'CPF_QA', paid: 2, total: 2, purchases: 1, open_cents: 0, last_sale_at: '2026-09-03T10:00:00Z', contacted_at: '2026-09-10T10:00:00Z', whatsapp_invite_available: 'PERMISSAO_QA' }] };
      },
    } }) },
    '@/lib/store/permissions': { storeCan: (_membership, capability) => capability === 'clientes_ler' || authorized },
    '@/lib/store/repurchase': helper, '@/lib/csv': loadTs('src/lib/csv.ts'),
  });
  const req = new Request('https://example.invalid/loja/recompra/exportar?contato=registrado');
  assert.equal((await GET(req)).status, 403);
  assert.equal(calls.length, 0);
  authorized = true;
  const response = await GET(req);
  assert.equal(response.status, 200);
  const csv = await response.text();
  assert.match(csv, /Pessoa QA/);
  assert.doesNotMatch(csv, /TELEFONE_QA|CPF_QA|secret_id|PERMISSAO_QA/);
  assert.equal(calls.at(-1).name, 'record_data_export');
  assert.equal(calls.at(-1).args.p_scope, 'loja/recompra');
  assert.equal(calls.at(-1).args.p_row_count, 1);
  auditAvailable = false;
  assert.equal((await GET(req)).status, 503);
});

test('marcação exige edição de clientes, não recebe loja pelo formulário e conserva o filtro', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const calls = [];
  const { markRepurchaseContacted } = loadTs('src/app/loja/recompra/actions.ts', {
    zod: { z }, 'next/cache': { revalidatePath() {} }, 'next/navigation': { redirect(path) { throw Error(path); } },
    '@/lib/store/repurchase': loadTs('src/lib/store/repurchase.ts', { './list-filters': { storeQueryText: queryText } }),
    '@/lib/store/context': { requireStoreCan: async (capabilities) => {
      assert.deepEqual(capabilities, ['clientes_ler', 'clientes_editar']);
      return { client: { async rpc(name, args) { calls.push({ name, args }); return { data: true }; } } };
    } },
  });
  const form = new FormData();
  form.set('customer_id', id);
  form.set('contato', 'pendente');
  form.set('unidade', 'foreign-qa');
  await assert.rejects(markRepurchaseContacted(form), /recompra\?q=&filtro=&ordem=pagos&contato=pendente&salvo=contato$/);
  assert.deepEqual(calls, [{ name: 'store_mark_repurchase_contacted', args: { p_customer_id: id } }]);
  form.set('customer_id', 'invalid');
  await assert.rejects(markRepurchaseContacted(form), /erro=contato$/);
  assert.equal(calls.length, 1);
});

test('convite consulta novamente a autorização antes de abrir o WhatsApp', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const unit = '22222222-2222-4222-8222-222222222222';
  const calls = [];
  let authorized = false;
  const listFilters = loadTs('src/lib/store/list-filters.ts', { '../ui/search-params.mjs': { queryText } });
  const { openRepurchaseInvitation } = loadTs('src/app/loja/recompra/actions.ts', {
    zod: { z }, 'next/navigation': { redirect(path) { throw Error(path); } },
    '@/lib/store/list-filters': listFilters,
    '@/lib/store/repurchase': loadTs('src/lib/store/repurchase.ts', { './list-filters': listFilters }),
    '@/lib/store/context': { requireStoreCan: async capability => {
      assert.equal(capability, 'clientes_ler');
      return { storeId: unit, client: { async rpc(name, args) {
        calls.push({ name, args });
        return { data: authorized ? { phone: '11900009999', store_name: 'Unidade QA' } : null };
      } } };
    } },
  });
  const form = new FormData();
  for (const [name, value] of Object.entries({ customer_id: id, unidade: unit, contato: 'pendente', phone: '11999999999', store_name: 'Unidade forjada' })) form.set(name, value);
  await assert.rejects(openRepurchaseInvitation(form), /contato=pendente&erro=convite$/);
  assert.deepEqual(calls[0], { name: 'store_repurchase_invitation', args: { p_customer_id: id } });
  authorized = true;
  await assert.rejects(openRepurchaseInvitation(form), error => {
    const url = new URL(error.message);
    assert.equal(url.origin, 'https://wa.me');
    assert.equal(url.pathname, '/5511900009999');
    assert.match(url.searchParams.get('text'), /Unidade QA/);
    assert.doesNotMatch(url.searchParams.get('text'), /forjada|parcelas|pagamentos|CPF/);
    return true;
  });
  form.set('unidade', 'foreign');
  await assert.rejects(openRepurchaseInvitation(form), /erro=convite$/);
  assert.equal(calls.length, 2);
});

test('lista mantém a conversa individual sem texto quando não há convite autorizado', async () => {
  const list = loadTs('src/lib/store/list-filters.ts', { '../ui/search-params.mjs': { queryText } });
  const base = { purchases: 1, paid: 1, total: 2, open_cents: 2000, last_sale_at: '2026-09-03', contacted_at: null };
  const rows = [
    { ...base, customer_id: '1', full_name: 'Pessoa QA', phone: '11900009991', whatsapp_invite_available: false },
    { ...base, customer_id: '2', full_name: 'Outra pessoa QA', phone: '11900009992', whatsapp_invite_available: true },
  ];
  const empty = () => null;
  const { default: Page } = loadTs('src/app/loja/recompra/page.tsx', {
    'react/jsx-runtime': jsxRuntime, 'next/link': { default: 'a' }, 'lucide-react': { MessageCircle: empty, Search: empty },
    '@/components/operator/count-up': { CountUp: empty }, '@/components/ui/list-toolbar': { ListToolbar: empty }, '@/components/list-pagination': { ListPagination: empty },
    '@/components/store/preapproval-badge': { PreapprovalBadge: empty }, '@/components/store/store-crumb': { StoreCrumb: empty },
    '@/components/pending-submit': { PendingSubmit: ({ children }) => jsxRuntime.jsx('button', { children }) },
    '@/lib/ui/labels': { formatCents: String, formatDateTime: String },
    '@/lib/store/list-filters': list,
    '@/lib/store/repurchase': loadTs('src/lib/store/repurchase.ts', { './list-filters': list }),
    '@/lib/store/permissions': { storeCan: () => false },
    './actions': { openRepurchaseInvitation() {} },
    '@/lib/store/context': { requireStoreCan: async () => ({ storeId: 'unit', membership: { role: 'store_admin' }, client: {
      rpc: async name => ({ data: name === 'store_repurchase_list' ? rows : [] }),
    } }) },
  });
  const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
  assert.match(html, /href="https:\/\/wa\.me\/5511900009991".*Abrir conversa no WhatsApp/);
  assert.match(html, /<form[^>]*>.*name="customer_id" value="2".*Abrir convite no WhatsApp/);
  assert.doesNotMatch(html, /wa\.me.*\?text=|wa\.me\/5511900009992/);
});

const customerId = '11111111-1111-4111-8111-111111111111';
const customerUnit = '22222222-2222-4222-8222-222222222222';
function fileNavigation() {
  return loadTs('src/lib/store/customer-file-navigation.ts', { '@/lib/security/document-ref.mjs': documentRef });
}

test('ficha só mostra a opção comercial após consulta booleana e mantém o contato neutro', async () => {
  const calls = [];
  let allowed = false;
  const customer = {
    id: customerId, full_name: 'Pessoa QA', phone: '11900009999', cpf: '11144477735', email: '', archived_at: null,
    created_at: '2026-09-03T10:00:00Z',
  };
  const empty = () => null;
  const button = ({ children }) => jsxRuntime.jsx('button', { children });
  const icons = { Calculator: empty, Contact: empty, FilePlus2: empty, MessageCircle: empty, NotebookPen: empty,
    Phone: empty, Sparkles: empty, UserRound: empty };
  const from = name => {
    const result = { data: name === 'customers' ? customer : name === 'store_customer_tags' ? null : [] };
    const query = new Proxy({}, { get(_, key) { return key === 'then' ? resolve => resolve(result) : () => query; } });
    return query;
  };
  const { default: Page } = loadTs('src/app/loja/clientes/[id]/page.tsx', {
    'react/jsx-runtime': jsxRuntime, 'next/link': { default: ({ scroll, ...props }) => jsxRuntime.jsx('a', props) }, 'lucide-react': icons,
    '@/lib/security/document-ref.mjs': documentRef, '@/lib/store/customer-file-navigation': fileNavigation(),
    '@/lib/ui/masks': { maskPhone: String, hideCpf: String }, '@/lib/ui/labels': { formatCpf: String, formatDay: String },
    '@/lib/store/permissions': { storeCan: (_, capability) => capability === 'propostas_criar' },
    '@/lib/store/customer-duplicate-review': { DUPLICATE_REVIEW_CAPABILITIES: ['clientes_editar'] },
    '@/lib/customer/email': { isLegacyImportedCustomerEmail: () => false },
    '@/components/store/store-toast': { StoreToast: empty }, '@/components/store/store-crumb': { StoreCrumb: empty },
    '@/components/customer-file': { CustomerFile: empty }, '@/components/pending-submit': { PendingSubmit: button },
    '@/app/loja/recompra/actions': { openRepurchaseInvitation() {} },
    '@/lib/store/context': { requireStoreCan: async () => ({
      storeId: customerUnit, storeName: 'Unidade QA', user: { id: 'user' }, membership: { role: 'store_staff' },
      client: { from, async rpc(name, args) { calls.push({ name, args }); return { data: allowed }; } },
    }) },
  });
  const view = async () => renderToStaticMarkup(await Page({ params: Promise.resolve({ id: customerId }), searchParams: Promise.resolve({}) }));
  const denied = await view();
  assert.doesNotMatch(denied, /Convidar para recomprar|novidades na loja|comprar no carn/);
  assert.match(denied, /href="https:\/\/wa\.me\/5511900009999\?text=Ol.*Tudo%20bem/);
  assert.deepEqual(calls, [{ name: 'store_repurchase_invitation_available', args: { p_customer_id: customerId } }]);
  allowed = true;
  const eligible = await view();
  assert.match(eligible, /<form[^>]*>.*name="customer_id".*Convidar para recomprar/);
  assert.doesNotMatch(eligible, /novidades na loja|comprar no carn/);
  customer.archived_at = '2026-11-27T10:00:00Z';
  assert.doesNotMatch(await view(), /Convidar para recomprar/);
  assert.equal(calls.length, 2);
});

test('retirada após abrir a ficha retorna à mesma aba e origem sem expor a mensagem', async () => {
  const calls = [];
  const list = loadTs('src/lib/store/list-filters.ts', { '../ui/search-params.mjs': { queryText } });
  const { openRepurchaseInvitation } = loadTs('src/app/loja/recompra/actions.ts', {
    zod: { z }, 'next/navigation': { redirect(path) { throw Error(path); } },
    '@/lib/store/list-filters': list,
    '@/lib/store/customer-file-navigation': fileNavigation(),
    '@/lib/store/repurchase': loadTs('src/lib/store/repurchase.ts', { './list-filters': list }),
    '@/lib/store/context': { requireStoreCan: async () => ({ storeId: customerUnit, client: {
      async rpc(name, args) { calls.push({ name, args }); return { data: null }; },
    } }) },
  });
  const form = new FormData();
  for (const [name, value] of Object.entries({ customer_id: customerId, unidade: customerUnit,
    origem_convite: 'ficha', aba: 'contatos', origem: 'atraso', pagina: '3', voltar: 'https://outside.example.invalid' })) form.set(name, value);
  await assert.rejects(openRepurchaseInvitation(form), error => {
    assert.equal(error.message, `/loja/clientes/${customerId}?aba=contatos&origem=atraso&pagina=3&erro=convite`);
    return true;
  });
  assert.deepEqual(calls, [{ name: 'store_repurchase_invitation', args: { p_customer_id: customerId } }]);
  form.delete('origem');
  form.set('aba', 'forjada');
  form.set('voltar', 'q=11144477735&etiqueta=Preferencial&next=https://outside.example.invalid');
  await assert.rejects(openRepurchaseInvitation(form), error => {
    const result = new URL(error.message, 'https://store.example.invalid');
    assert.equal(result.pathname, `/loja/clientes/${customerId}`);
    assert.equal(result.searchParams.get('aba'), null);
    assert.equal(result.searchParams.get('erro'), 'convite');
    assert.doesNotMatch(error.message, /11144477735|outside\.example/);
    const back = new URLSearchParams(result.searchParams.get('voltar'));
    assert.equal(back.get('etiqueta'), 'Preferencial');
    return true;
  });
});
