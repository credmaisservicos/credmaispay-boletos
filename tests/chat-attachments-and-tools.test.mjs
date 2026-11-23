import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as chatFiles from '../src/lib/application-chat-files.mjs';

const { chatAttachmentFolder, CHAT_ATTACHMENT_PATH } = chatFiles;
const STORE = '11111111-1111-4111-8111-111111111111';
const APP = '22222222-2222-4222-8222-222222222222';
const FILE = '33333333-3333-4333-8333-333333333333';
const migration = readFileSync(new URL('../supabase/migrations/202611120180_chat_attachments_and_tools.sql', import.meta.url), 'utf8');

test('chat file folder: store and application UUIDs, lowercase, never a CPF', () => {
  assert.equal(chatAttachmentFolder(STORE, APP), `${STORE}/${APP}`);
  assert.equal(chatAttachmentFolder(STORE.toUpperCase(), APP), `${STORE}/${APP}`);
  assert.equal(chatAttachmentFolder('12345678901', APP), null);
  assert.equal(chatAttachmentFolder(STORE, '../etc'), null);
  assert.equal(chatAttachmentFolder(null, APP), null);
  assert.ok(CHAT_ATTACHMENT_PATH.test(`${STORE}/${APP}/${FILE}.pdf`));
  assert.ok(!CHAT_ATTACHMENT_PATH.test(`12345678901/${APP}/${FILE}.pdf`));
  assert.ok(!CHAT_ATTACHMENT_PATH.test(`${STORE}/${FILE}.png`));
  assert.ok(!CHAT_ATTACHMENT_PATH.test(`${STORE}/${APP}/${FILE}.exe`));
});

function route(path, { context }) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  const imports = {
    'next/server': { NextResponse: { redirect: (url) => ({ redirected: String(url) }) } },
    '@/lib/auth/access': { getAccessContext: async () => context },
    '@/lib/store/permissions': { storeCan: (membership, capability) => membership.role === 'store_admin'
      || (membership.role === 'store_staff' && capability === 'vender' && membership.staff_permissions?.vender !== false && membership.staff_profile !== 'caixa') },
    '@/lib/supabase/admin': { createSupabaseAdminClient: () => { throw new Error('admin must not be reached'); } },
    '@/lib/http/bounded-body': { BodyTooLargeError: class extends Error {}, readBoundedFormData: async (request) => request.formData() },
    '@/lib/attachment-file.mjs': { MAX_UPLOAD_REQUEST_BYTES: 1 },
    '@/lib/attachment-upload': { uploadAttachment: async () => { throw new Error('upload must not be reached'); }, removeUpload: async () => {} },
    '@/lib/application-chat-files.mjs': chatFiles,
  };
  vm.runInNewContext(output, { module, exports: module.exports, Response, URL, require: (name) => { if (!(name in imports)) throw new Error(`Unexpected dependency ${name}`); return imports[name]; } });
  return module.exports;
}
const member = (role, extra = {}) => ({ membership: { active: true, role, ...extra }, user: { id: STORE }, client: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }) } });
const post = (fields) => { const body = new FormData(); for (const [key, value] of Object.entries(fields)) body.set(key, value); return new Request('http://x/api/solicitacoes/anexo', { method: 'POST', body }); };

test('chat upload route: only store members and operators, valid id, application must be visible', async () => {
  const path = '../src/app/api/solicitacoes/anexo/route.ts';
  assert.equal((await route(path, { context: member('customer') }).POST(post({}))).status, 403);
  assert.equal((await route(path, { context: member('field_agent') }).POST(post({}))).status, 403);
  assert.equal((await route(path, { context: null }).POST(post({}))).status, 403);
  assert.equal((await route(path, { context: member('store_staff') }).POST(post({ application_id: 'x' }))).status, 400);
  assert.equal((await route(path, { context: member('operator') }).POST(post({ application_id: APP }))).status, 404);
});

test('chat download route: denied role and unreadable attachment', async () => {
  const path = '../src/app/api/solicitacoes/anexo/[id]/route.ts';
  const params = Promise.resolve({ id: FILE });
  assert.equal((await route(path, { context: member('customer') }).GET(new Request('http://x'), { params })).status, 403);
  assert.equal((await route(path, { context: member('store_staff', { staff_profile: 'caixa' }) }).GET(new Request('http://x'), { params })).status, 403);
  assert.equal((await route(path, { context: member('store_admin') }).GET(new Request('http://x'), { params })).status, 404);
  assert.equal((await route(path, { context: member('operator') }).GET(new Request('http://x'), { params: Promise.resolve({ id: 'bad' }) })).status, 400);
});

test('chat attachments: RLS read policy, register only through the RPC, path scoped to the application', () => {
  assert.match(migration, /alter table public\.application_message_attachments enable row level security/);
  assert.match(migration, /grant select on public\.application_message_attachments to authenticated/);
  assert.doesNotMatch(migration, /grant (insert|update|delete)[^;]*application_message_attachments/);
  assert.match(migration, /left\(p_object_path, 74\) <> v_app\.store_id::text \|\| '\/' \|\| v_app\.id::text \|\| '\/'/);
  assert.match(migration, /'application-chat', 'application-chat', false/);
});

test('template test send: 5 per hour per administrator, recipient comes from the caller account only', () => {
  const fn = migration.slice(migration.indexOf('create function public.begin_message_template_test'), migration.indexOf('grant execute on function public.begin_message_template_test'));
  assert.match(fn, /begin_message_template_test\(p_key text\)/, 'no recipient parameter');
  assert.match(fn, /private\.operator_can\('admin'\)/);
  assert.match(fn, /created_at > now\(\) - interval '1 hour'\) >= 5 then/);
  assert.match(fn, /errcode = '54000'/);
  assert.match(fn, /pg_advisory_xact_lock/);
  assert.match(fn, /auth\.users u where u\.id = v_uid/);
  assert.match(fn, /f\.user_id = v_uid and f\.factor_type = 'phone' and f\.status = 'verified'/);
  const action = readFileSync(new URL('../src/app/actions/message-test.ts', import.meta.url), 'utf8');
  assert.match(action, /"54000"/);
  assert.doesNotMatch(action, /formData\.get\("(email|phone|to)"\)/, 'the browser never picks the recipient');
});

test('settings undo whitelist: database and screen agree, lists included, 2FA and automatic approval excluded', () => {
  const sqlBlock = migration.slice(migration.indexOf('v_allowed constant text[] := array['), migration.indexOf('];', migration.indexOf('v_allowed constant')));
  const sqlKeys = new Set([...sqlBlock.matchAll(/'([a-z0-9_]+)'/g)].map((match) => match[1]));
  const source = readFileSync(new URL('../src/lib/operator/settings-history.ts', import.meta.url), 'utf8');
  const tsBlock = source.slice(source.indexOf('REVERTIBLE_SETTINGS = new Set(['), source.indexOf(']);', source.indexOf('REVERTIBLE_SETTINGS')));
  const tsKeys = new Set([...tsBlock.matchAll(/"([a-z0-9_]+)"/g)].map((match) => match[1]));
  assert.deepEqual([...tsKeys].sort(), [...sqlKeys].sort());
  for (const key of ['overdue_reminder_days', 'hours_days', 'max_installments_by_segment', 'bureau_default_items', 'bureau_quick_items', 'bureau_full_items']) assert.ok(sqlKeys.has(key), key);
  for (const key of ['require_operator_mfa', 'auto_approve_enabled', 'operator_alert_phones']) assert.ok(!sqlKeys.has(key), key);
  assert.match(migration, /raise exception 'setting changed again' using errcode = '55000'/);
});
