import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { readFileSync } from "node:fs";
import { readSource } from "./_source.mjs";

const require = createRequire(import.meta.url);
const token = 'a'.repeat(43);
const item = (number, status, amount_cents) => ({ number, status, amount_cents, updated_cents: null, due_on: '2026-12-01', paid_at: status === 'paid' ? '2026-11-01' : null, boleto_url: null, digitable_line: null });
async function portal(data, configured = false, status = "ok", contractStatus = "ok", expired = { status: "ok", data: null }, link = token, identity = null) {
  const imports = {
    'next/headers': { cookies: async () => ({ get: () => ({ value: "b".repeat(43) }) }) },
    '@/lib/identity/contract-capture': { contractIdentityCaptureEnabled: () => true, contractIdentityCookie: () => 'challenge' },
    '@/lib/identity/capture': { CAPTURE_TOKEN_PATTERN: /^[a-z]{43}$/ },
    '@/lib/supabase/admin': { createSupabaseAdminClient: () => ({ rpc: async () => ({ data: identity }) }) },
    './identity-review': { PortalIdentityReview: () => createElement('button', null, 'Atualizar situação') },
    './contract-form': { ContractAcceptForm: () => createElement('button', null, 'Aceitar contrato') },
    'next/image': { default: () => null },
    'next/server': { connection: async () => {} },
    '@/lib/bank/asaas': { getBankConfig: () => configured ? {} : null },
    '@/app/cliente/(app)/installment-pix': { InstallmentPix: props => createElement('button', null, `PIX-${props.agreement ? 'agreement' : 'common'}-${props.number}`) },
    '@/lib/supabase/public-rpc-view': { readPublicRpc: async name => name === "expired_portal_store_contact" ? expired
      : name === "portal_view" ? { status, data } : { status: contractStatus, data: identity ? { status: "pending", body: "Teste", identity_required: true, sha256: "f".repeat(64) } : null } },
    '@/lib/ui/labels': { formatCents: cents => `BRL ${cents}`, formatDay: day => day },
    '@/lib/billing/payment-terms': { isPaymentFrequency: () => false },
  };
  const source = readFileSync(new URL('../src/app/c/[token]/page.tsx', import.meta.url), "utf8"); // raw: compiled
  const output = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, require: name => imports[name] ?? ((name.startsWith('@/') || name.startsWith('./')) ? new Proxy({}, { get: () => () => null }) : require(name)) });
  return renderToStaticMarkup(await module.exports.default({ params: Promise.resolve({ token: link }) }));
}
const base = { customer_first_name: 'Ana', protocol: '123', store_name: 'Loja', sale_status: 'active', contract_payment_allowed: true, entry_cents: 20000, entry_status: 'pending', installment_count: 2, late_fee_bps: 200, late_interest_monthly_bps: 100, today: '2026-11-10', installments: [item(1, 'paid', 10000), item(2, 'open', 10000)], agreement: null };

test('portal oferece recuperação quando a leitura está indisponível e reserva a expiração para link inválido', async () => {
  assert.match(await portal(null, false, "unavailable"), /Não foi possível carregar o carnê/);
  assert.doesNotMatch(await portal(null, false, "unavailable"), /link expirou/);
  assert.match(await portal(null), /Este link expirou/);
  const pending = await portal({ ...base, contract_payment_allowed: false }, true, "ok", "unavailable");
  assert.match(pending, /Termo de aceite da compra/);
  assert.doesNotMatch(pending, /PIX-/);
});
test('só o aceite expirado reconhecido oferece WhatsApp comercial sem enviar o token', async () => {
  const contact = { status: 'ok', data: { whatsapp: '5511980007000' } };
  const html = await portal(null, false, 'ok', 'ok', contact);
  assert.match(html, /Link de aceite expirado/);
  assert.match(html, /href="https:\/\/wa\.me\/5511980007000" target="_blank" rel="noreferrer"/);
  assert.doesNotMatch(html, new RegExp(token));
  assert.doesNotMatch(await portal(null, false, 'ok', 'ok', contact, 'short'), /wa\.me|Link de aceite expirado/);
  assert.doesNotMatch(await portal(null, false, 'unavailable', 'ok', contact), /wa\.me|Link de aceite expirado/);
  assert.doesNotMatch(await portal(null, false, 'ok', 'ok', { status: 'ok', data: { whatsapp: null } }), /wa\.me/);
  assert.match(await portal(null, false, 'ok', 'ok', { status: 'unavailable' }), /Não foi possível carregar o carnê/);
});
test('saldo do portal inclui entrada pendente e deixa de somá-la quando paga', async () => {
  assert.match(await portal(base), /Em aberto<\/small><strong>BRL 30000/);
  for (const entry_status of ['paid', 'cancelled', 'not_required']) {
    assert.match(await portal({ ...base, entry_status }), /Em aberto<\/small><strong>BRL 10000/);
  }
});
test('pagamentos do acordo têm contagem e total próprios no portal', async () => {
  const html = await portal({ ...base, agreement: { total_cents: 18000, installment_count: 2, installments: [item(1, 'paid', 9000), item(2, 'open', 9000)] } });
  assert.match(html, /Pago no acordo: <strong>BRL 9000<\/strong> em 1 de 2/);
  assert.match(html, /Pagas da compra original/);
  assert.match(html, /Em aberto<\/small><strong>BRL 39000/);
});
test('total recebido no acordo usa o valor bruto registrado e saldo usa valor atualizado', async () => {
  const html = await portal({ ...base, entry_status: 'paid', agreement: { total_cents: 18000, installment_count: 2, installments: [{ ...item(1, 'paid', 9000), paid_amount_cents: 9300 }, { ...item(2, 'open', 9000), updated_cents: 9500 }] } });
  assert.match(html, /Pago no acordo: <strong>BRL 9300<\/strong>/);
  assert.match(html, /Em aberto<\/small><strong>BRL 19500/);
});
test('portal oferece Pix para acordo e oculta parcela com boleto mesmo sem URL', async () => {
  const html = await portal({ ...base, installments: [{ ...item(1, 'open', 10000), has_boleto_charge: true }, { ...item(2, 'open', 10000), has_boleto_charge: false }], agreement: { total_cents: 9000, installment_count: 1, installments: [item(1, 'open', 9000)] } }, true);
  assert.doesNotMatch(html, /PIX-common-1/);
  assert.match(html, /PIX-common-2/);
  assert.match(html, /PIX-agreement-1/);
});
test('portal pendente de aceite esconde Pix, boletos e linhas digitáveis', async () => {
  const html = await portal({ ...base, contract_payment_allowed: false,
    installments: [{ ...item(1, 'open', 10000), boleto_url: 'https://example.test/boleto', digitable_line: '1234567890' }],
    agreement: { total_cents: 9000, installment_count: 1, installments: [{ ...item(1, 'open', 9000), boleto_url: 'https://example.test/acordo', digitable_line: '9876543210' }] },
  }, true);
  assert.doesNotMatch(html, /PIX-|Abrir boleto|Copiar linha digitável|Código de barras/);
  assert.match(html, /Aguarde a confirmação do contrato para liberar o pagamento/);
});

test('portal só anuncia o passo de aceite se a identidade estiver pronta', async () => {
  const render = state => portal({ ...base, contract_payment_allowed: false }, false, "ok", "ok", undefined, token, state);
  for (const state of ["collect", "retry", "closed", "unavailable", "pending_review"]) {
    const html = await render(state);
    assert.doesNotMatch(html, /Passo 2 de 2|Aceitar contrato/);
    if (state === "pending_review") assert.match(html, /Passo 1 de 2.*Atualizar situação/);
  }
  assert.match(await render("ready"), /Passo 2 de 2.*Aceitar contrato/);
});
