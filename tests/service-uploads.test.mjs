import { readSource } from "./_source.mjs";
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { inspectUpload, MAX_ATTACHMENT_BYTES } from '../src/lib/attachment-file.mjs';
import { contactLinks, fillReply, slaStatus, averageStars } from '../src/lib/operator/service-rules.mjs';

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const file = (bytes, name = 'a.png') => new File([bytes], name);

test('upload validation: real type, size and empty files', async () => {
  assert.equal((await inspectUpload(file(png))).ext, 'png');
  assert.equal((await inspectUpload(file(new TextEncoder().encode('%PDF-1'), 'a.pdf'))).mime, 'application/pdf');
  assert.deepEqual(await inspectUpload(file(new TextEncoder().encode('hello'), 'a.png')), { error: 'tipo' });
  assert.deepEqual(await inspectUpload(file(new Uint8Array(MAX_ATTACHMENT_BYTES + 1))), { error: 'tamanho' });
  assert.deepEqual(await inspectUpload(file(new Uint8Array())), { error: 'erro' });
  assert.deepEqual(await inspectUpload('not a file'), { error: 'erro' });
});

function route(path, { context, formData, env = {}, fetchImpl = fetch }) {
  const imports = {
    'server-only': {},
    'next/server': { NextResponse: { redirect: (url) => ({ redirected: String(url) }) } },
    '@/lib/auth/access': { getAccessContext: async () => context },
    '@/lib/supabase/admin': { createSupabaseAdminClient: () => { throw new Error('admin must not be reached'); } },
    '@/lib/http/bounded-body': { BodyTooLargeError: class extends Error {}, readBoundedBody: async () => new Uint8Array(), readBoundedFormData: async () => formData },
    '@/lib/attachment-file.mjs': { MAX_UPLOAD_REQUEST_BYTES: 1 },
    '@/lib/attachment-upload': { uploadAttachment: async () => { throw new Error('upload must not be reached'); }, removeUpload: async () => {} },
  };
  const paths = {
    '@/lib/support-attachments': '../src/lib/support-attachments.ts',
    '@/lib/support-form-state': '../src/lib/support-form-state.ts',
  };
  imports['@/lib/ui/search-params.mjs'] = { queryText: value => value ?? '' };
  imports['@/lib/store/list-filters'] = { storeListPage: () => 1 };
  const load = (sourcePath) => {
    const source = readFileSync(new URL(sourcePath, import.meta.url), "utf8"); // raw: compiled
    const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} };
    vm.runInNewContext(output, { module, exports: module.exports, Response, Headers, URL, URLSearchParams, process: { env }, fetch: fetchImpl, require: (name) => {
      if (name in imports) return imports[name];
      if (name in paths) return load(paths[name]);
      throw new Error(`Unexpected dependency ${name}`);
    } });
    return module.exports;
  };
  return load(path);
}
const form = (entries) => { const data = new FormData(); for (const [key, value] of Object.entries(entries)) data.set(key, value); return data; };
const ID = '11111111-1111-4111-8111-111111111111';
const member = (role) => ({ membership: { active: true, role }, user: { id: ID }, client: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }) } });

test('request upload route: only operators, valid id, request must be visible', async () => {
  const path = '../src/app/api/operador/atendimentos/anexo/route.ts';
  assert.equal((await route(path, { context: member('store_admin'), formData: form({}) }).POST(new Request('http://x', { method: 'POST' }))).status, 403);
  assert.equal((await route(path, { context: null, formData: form({}) }).POST(new Request('http://x', { method: 'POST' }))).status, 403);
  assert.equal((await route(path, { context: member('operator'), formData: form({ request_id: 'zzz' }) }).POST(new Request('http://x', { method: 'POST' }))).status, 400);
  assert.equal((await route(path, { context: member('operator'), formData: form({ request_id: ID }) }).POST(new Request('http://x', { method: 'POST' }))).status, 404);
});

test('request upload route forwards the verified operator session to Go when configured', async () => {
  const path = '../src/app/api/operador/atendimentos/anexo/route.ts';
  const ID = '11111111-1111-4111-8111-111111111111';
  let forwarded;
  const context = member('operator');
  context.client.auth = { getSession: async () => ({ data: { session: { access_token: 'verified-session-token' } } }) };
  const response = await route(path, {
    context,
    formData: form({}),
    env: { GO_BACKEND_INTERNAL_URL: 'http://go-backend:8080' },
    fetchImpl: async (url, options) => {
      forwarded = { url: String(url), options };
      return new Response(null, { status: 303, headers: { Location: `/operador/atendimentos?pedido=${ID}&anexo=1#detalhe` } });
    },
  }).POST(new Request(`http://next.test/api/operador/atendimentos/anexo?request_id=${ID}&back=status`, {
    method: 'POST',
    headers: { 'content-type': 'multipart/form-data; boundary=test' },
    body: 'multipart bytes',
  }));
  assert.ok(forwarded, 'the Go backend must receive the request');
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), `/operador/atendimentos?pedido=${ID}&anexo=1#detalhe`);
  assert.equal(forwarded.url, `http://go-backend:8080/api/operador/atendimentos/anexo?request_id=${ID}&back=status`);
  assert.equal(forwarded.options.headers.authorization, 'Bearer verified-session-token');
  assert.equal(forwarded.options.redirect, 'manual');
});

test('support upload route: customers denied, ticket of another store is invisible', async () => {
  const path = '../src/app/api/suporte/anexo/route.ts';
  assert.equal((await route(path, { context: member('customer'), formData: form({}) }).POST(new Request('http://x', { method: 'POST' }))).status, 403);
  assert.equal((await route(path, { context: member('store_staff'), formData: form({ ticket_id: 'x' }) }).POST(new Request('http://x', { method: 'POST' }))).status, 400);
  assert.equal((await route(path, { context: member('store_staff'), formData: form({ ticket_id: ID }) }).POST(new Request('http://x', { method: 'POST' }))).status, 404);
});

test('support download route: denied role and unreadable attachment', async () => {
  const path = '../src/app/api/suporte/anexo/[id]/route.ts';
  const params = Promise.resolve({ id: ID });
  assert.equal((await route(path, { context: member('customer') }).GET(new Request('http://x'), { params })).status, 403);
  assert.equal((await route(path, { context: member('store_admin') }).GET(new Request('http://x'), { params })).status, 404);
});

test('service rules', () => {
  // Friday 10:00 BRT + 1 day lands on Saturday and moves to Monday 10:00.
  const created = '2026-11-13T13:00:00Z';
  assert.equal(slaStatus(created, Date.parse('2026-11-16T10:00:00Z')).late, false);
  assert.match(slaStatus(created, Date.parse('2026-11-16T10:00:00Z')).text, /^vence em 3 h$/);
  assert.match(slaStatus('2026-11-10T13:00:00Z', Date.parse('2026-11-11T16:00:00Z')).text, /^atrasado 3 h$/);
  assert.equal(contactLinks('(11) 99999-0000', 'Maria Souza').tel, 'tel:+5511999990000');
  assert.match(contactLinks('5511999990000').wa, /^https:\/\/wa\.me\/5511999990000\?text=/);
  assert.equal(contactLinks('123'), null);
  assert.equal(fillReply('Oi {primeiro_nome}', { nome: 'Ana Lima' }), 'Oi Ana');
  assert.equal(fillReply('Protocolo {protocolo}', { nome: 'Ana' }), null);
  assert.equal(averageStars([5, 4, null, 0].filter((v) => v !== null)), 4.5);
});

test("stored document check trusts the real bytes, not the declared size or type", async () => {
  const { storedBytesProblem } = await import("../src/lib/attachment-file.mjs");
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
  assert.equal(storedBytesProblem(pdf, "application/pdf", 10), null);
  assert.equal(storedBytesProblem(pdf, "image/jpeg", 10), "tipo");
  assert.equal(storedBytesProblem(pdf, "application/pdf", 4), "tamanho");
  assert.equal(storedBytesProblem(new Uint8Array(), "application/pdf", 10), "tamanho");
});
