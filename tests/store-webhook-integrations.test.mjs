import assert from "node:assert/strict";
import { createElement } from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { z } from "zod";
import * as apiKeys from "../src/lib/store/api-keys.ts";
import { loadTs } from "./_ts-module.mjs";

const store = "22c67089-9769-418d-b605-727a92cfbb73";
const other = "36e3aad2-22c8-4c85-95c1-7c59bbc1a293";
const id = "05b114fd-27a6-447d-aa3d-9bdf2d43f9f7";
const secret = "71".repeat(32);
const box = "fixture-encrypted-key";
const url = "https://webhook.example.invalid/events";
const testEnvironment = { STORE_API_ENVIRONMENT: "test" };
const noOp = () => null;
const redirect = path => { throw new Error(path); };
const links = { default: props => createElement("a", props) };
const errorNotes = { ErrorNote: ({ children }) => createElement("p", { role: "alert" }, children) };

function webhookActions(environment = testEnvironment) {
  const calls = [];
  const auth = { role: "store_admin", preview: false, blocked: false, billingCheckError: false, fresh: true, configured: true,
    response: { data: true }, publicDestination: true };
  const app = loadTs("src/app/loja/integracoes/actions.ts", {
    zod: { z }, "@/lib/store/api-keys": apiKeys,
    "next/cache": { revalidatePath: path => calls.push(["revalidate", path]) },
    "next/navigation": { redirect },
    "@/lib/preview/client": { isPreviewMode: async () => auth.preview },
    "@/lib/store/context": { requireStore: async allowBlocked => {
      assert.equal(allowBlocked, true);
      return { storeId: store, membership: { role: auth.role }, blocked: auth.blocked, billingCheckError: auth.billingCheckError,
        client: { rpc: async (name, args) => { calls.push([name, args]); return auth.response; } } };
    } },
    "@/lib/auth/step-up": { requireFreshMfa: async (_client, path) => {
      if (!auth.fresh) throw new Error(`reconfirm:${path}`);
      calls.push(["mfa", path]);
    } },
    "@/lib/auth/step-up-target": { stepUpHref: path => `reconfirm:${path}` },
    "@/lib/store/webhook-transport": {
      normalizeStoreWebhookUrl: loadTs("src/lib/store/webhook-transport.ts").normalizeStoreWebhookUrl,
      validateStoreWebhookDestination: async value => { calls.push(["dns", value]); return auth.publicDestination; },
    },
    "@/lib/store/webhook-key": {
      storeWebhookKey: () => auth.configured ? Buffer.alloc(32) : null,
      createStoreWebhookSecret: (key, unitId, requestId) => {
        assert.equal(key.length, 32);
        calls.push(["sealing", unitId, requestId]);
        return { secret, box };
      },
    },
  }, environment);
  return { ...app, calls, auth };
}

function form(overrides = {}) {
  const data = new FormData();
  for (const [field, value] of Object.entries({ unidade: store, pedido: id, registro: id, url, confirmar: "on", ...overrides })) {
    if (value !== null) data.set(field, value);
  }
  return data;
}

test("webhook registration requires the active admin, environment, billing, URL confirmation and recent MFA before DNS", async () => {
  const { installStoreWebhook, auth, calls } = webhookActions();
  for (const [field, value] of [["preview", true], ["role", "store_staff"], ["blocked", true], ["billingCheckError", true], ["configured", false]]) {
    const original = auth[field];
    auth[field] = value;
    assert.ok((await installStoreWebhook({ secret }, form())).error);
    auth[field] = original;
  }
  for (const fields of [{ unidade: other }, { pedido: "bad" }, { confirmar: null }, { url: "https://webhook.example.invalid:8443/" }, { url: "https://127.0.0.1/" }]) {
    assert.ok((await installStoreWebhook({}, form(fields))).error);
  }
  const disabled = webhookActions({ STORE_API_ENVIRONMENT: "unknown" });
  assert.ok((await disabled.installStoreWebhook({}, form())).error);
  assert.deepEqual(disabled.calls, []);
  auth.fresh = false;
  await assert.rejects(installStoreWebhook({}, form()), /reconfirm:\/loja\/integracoes/);
  assert.deepEqual(calls, []);

  auth.fresh = true;
  auth.publicDestination = false;
  assert.match((await installStoreWebhook({}, form())).error, /destino público/);
  assert.deepEqual(calls, [["mfa", "/loja/integracoes"], ["dns", url]]);
});

test("webhook registration returns a secret once and persists only its encrypted box", async () => {
  const { installStoreWebhook, auth, calls } = webhookActions();
  const submitted = form({ url: "https://WEBHOOK.EXAMPLE.INVALID:443/events" });
  assert.deepEqual(await installStoreWebhook({}, submitted), { secret });
  assert.deepEqual(calls, [
    ["mfa", "/loja/integracoes"], ["dns", url], ["sealing", store, id],
    ["install_store_webhook", { p_store_id: store, p_request_id: id, p_url: url, p_secret_box: box, p_confirmed: true }],
    ["revalidate", "/loja/integracoes"],
  ]);
  assert.doesNotMatch(JSON.stringify(calls), new RegExp(secret));
  auth.response = { data: false };
  const replay = await installStoreWebhook({ secret }, submitted);
  assert.match(replay.error, /já foi concluída/);
  assert.equal(replay.secret, undefined);
  auth.response = { error: { code: "28000", message: "private database detail" } };
  await assert.rejects(installStoreWebhook({}, submitted), /reconfirm:\/loja\/integracoes/);
});

test("delivery retry and webhook shutdown enforce scope, explicit shutdown, billing and reauthentication", async () => {
  const { retryStoreWebhook, disableStoreWebhook, auth, calls } = webhookActions();
  await assert.rejects(disableStoreWebhook(form({ confirmar: null })), /webhook_erro=confirmar/);
  await assert.rejects(retryStoreWebhook(form({ unidade: other })), /webhook_erro=unidade/);
  auth.preview = true;
  await assert.rejects(retryStoreWebhook(form()), /permissao=1/);
  auth.preview = false;
  auth.role = "store_staff";
  await assert.rejects(disableStoreWebhook(form()), /permissao=1/);
  auth.role = "store_admin";
  auth.billingCheckError = true;
  await assert.rejects(retryStoreWebhook(form()), /webhook_erro=unidade_bloqueada/);
  auth.billingCheckError = false;
  auth.blocked = true;
  await assert.rejects(retryStoreWebhook(form()), /webhook_erro=unidade_bloqueada/);
  auth.fresh = false;
  await assert.rejects(disableStoreWebhook(form()), /reconfirm:\/loja\/integracoes/);
  assert.deepEqual(calls, []);

  auth.fresh = true;
  await assert.rejects(disableStoreWebhook(form()), /webhook=desativado/);
  auth.blocked = false;
  await assert.rejects(retryStoreWebhook(form({ confirmar: null })), /webhook=reenfileirado/);
  assert.deepEqual(calls.filter(([name]) => name.endsWith("store_webhook")), [
    ["disable_store_webhook", { p_store_id: store, p_endpoint_id: id }],
    ["retry_store_webhook", { p_store_id: store, p_delivery_id: id }],
  ]);
});

function settingsPage({ preview = false, enabled = true, confirmed = true, blocked = false, environment = testEnvironment,
  membership = "store_admin", deliveryError = false } = {}) {
  const calls = [];
  const end = { id, endpoint_url: url, enabled: true, created_at: "2026-11-27T12:00:00Z" };
  const failed = { delivery_id: id, event_type: "solicitacao.aprovada", status: "failed", attempt: 3, created_at: end.created_at,
    next_attempt_at: end.created_at, last_status: 503, last_error: "timeout", can_retry: true };
  const inactive = { ...failed, delivery_id: other, event_type: "contrato.aceito", status: "disabled", can_retry: false, last_error: "raw-private-text" };
  const shared = {
    "react/jsx-runtime": jsxRuntime, "next/link": links, "@/components/ui": errorNotes,
    "@/components/confirm-action": { ConfirmAction: props => createElement("button", { title: props.warning }, props.label) },
    "@/components/pending-submit": { PendingSubmit: ({ children }) => createElement("button", null, children) },
    "@/lib/ui/labels": { formatMonth: value => value, formatDateTime: value => value },
    "@/lib/auth/step-up-target": { stepUpHref: path => "/entrar/verificar?voltar=" + path },
    "./webhook-install-form": { WebhookInstallForm: ({ replace }) => createElement("button", null, replace ? "Substituir webhook" : "Configurar webhook") },
  };
  const section = loadTs("src/app/loja/integracoes/webhooks-section.tsx", shared);
  const { default: Page } = loadTs("src/app/loja/integracoes/page.tsx", {
    "@/components/chronicle/page-header": loadTs("src/components/chronicle/page-header.tsx", { "react/jsx-runtime": jsxRuntime }),
    ...shared,
    "next/navigation": { redirect },
    "@/components/account-panel": { verifiedFactor: () => true },
    "@/lib/auth/step-up": { recentMfa: () => confirmed },
    "@/lib/store/api-keys": apiKeys,
    "@/lib/preview/client": { isPreviewMode: async () => preview },
    "@/lib/store/webhook-key": { storeWebhookKey: () => enabled ? Buffer.alloc(32) : null },
    "@/lib/store/context": { requireStore: async () => ({ storeId: store, storeName: "QA", membership: { role: membership }, user: { factors: [] }, blocked,
      client: {
        auth: { getClaims: async () => ({ data: { claims: {} } }) },
        rpc: async (name, args) => {
          calls.push([name, args]);
          if (name === "list_store_webhooks") return { data: [end] };
          if (name === "list_store_webhook_deliveries") return deliveryError ? { error: { code: "503" } } : { data: [failed, inactive] };
          return { data: [] };
        },
      },
    }) },
    "./key-issue-form": { KeyIssueForm: noOp },
    "./webhooks-section": section,
  }, environment);
  return { calls, async render() { return renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) })); } };
}

test("webhook management is conditional and the history shows readable errors with retry only where permitted", async () => {
  for (const input of [{ enabled: false }, { preview: true }, { environment: {} }]) {
    const page = settingsPage(input);
    assert.doesNotMatch(await page.render(), /Histórico de entregas|Substituir webhook/);
    assert.ok(page.calls.every(([name]) => !name.includes("webhook")));
  }
  const stranger = settingsPage({ membership: "store_staff" });
  await assert.rejects(stranger.render(), /permissao=1/);
  assert.deepEqual(stranger.calls, []);

  const open = settingsPage();
  const html = await open.render();
  assert.match(html, /Webhooks.*Homologação.*Histórico de entregas/);
  assert.match(html, /Substituir webhook/);
  assert.match(html, /Solicitação aprovada.*Falhou.*503/);
  assert.doesNotMatch(html, /raw-private-text/);
  assert.equal((html.match(/>Reenviar<\/button>/g) ?? []).length, 1);
  assert.ok(open.calls.some(([name, args]) => name === "list_store_webhook_deliveries" && args.p_store_id === store));
  assert.doesNotMatch(await settingsPage({ blocked: true }).render(), /Substituir webhook|>Reenviar<\/button>/);
  const pendingMfa = await settingsPage({ confirmed: false }).render();
  assert.match(pendingMfa, /Confirmar código para gerenciar webhooks/);
  assert.doesNotMatch(pendingMfa, /Substituir webhook|>Reenviar<\/button>/);
  assert.match(await settingsPage({ deliveryError: true }).render(), /Não foi possível consultar as entregas/);
});

test("the destination dialog confirms the HTTPS URL and removes the signing secret when closed", () => {
  let requestId = id;
  let state = {};
  const react = {
    useState: value => value === null ? [requestId, value => { requestId = value; }] : [value, noOp],
    useActionState: () => [state, noOp, false],
    useEffect: noOp,
    useId: () => "dialog-test",
    useRef: () => ({ current: null }),
  };
  const components = loadTs("src/app/loja/integracoes/integration-dialog.tsx", {
    "react/jsx-runtime": jsxRuntime, react, "lucide-react": { X: noOp },
  });
  const { WebhookInstallForm } = loadTs("src/app/loja/integracoes/webhook-install-form.tsx", {
    "react/jsx-runtime": jsxRuntime, react,
    "./integration-dialog": components,
    "@/components/copy-button": { CopyButton: noOp },
    "./actions": { installStoreWebhook: noOp },
  });
  const render = () => WebhookInstallForm({ unitId: store, replace: true });
  const input = renderToStaticMarkup(render());
  assert.match(input, /<dialog[^>]*aria-labelledby=/);
  assert.match(input, /type="url"[^>]*name="url"/);
  assert.match(input, /name="confirmar"/);
  assert.match(input, /porta 443/);
  assert.match(input, /pendentes do destino atual/);
  assert.doesNotMatch(input, new RegExp(secret));
  state = { secret };
  const active = components.IntegrationLauncher(render().props);
  const fields = active.props.children.find(child => typeof child?.type === "function");
  const issued = renderToStaticMarkup(active);
  assert.match(issued, /Segredo de assinatura/);
  assert.match(issued, new RegExp(secret));
  assert.doesNotMatch(issued, /name="url"/);
  const signed = fields.type(fields.props);
  const dialog = components.IntegrationDialog(signed.props);
  dialog.props.onClose();
  const closed = renderToStaticMarkup(render());
  assert.match(closed, />Substituir webhook<\/button>/);
  assert.doesNotMatch(closed, /<dialog/);
  assert.doesNotMatch(closed, new RegExp(secret));
});
