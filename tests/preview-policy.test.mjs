import assert from "node:assert/strict";
import test from "node:test";
import { hasPreviewBrowserMarker, isAllowedPreviewRequest, isPreviewPagePath, isPreviewAvailable, isReadOnlyPreviewMethod, shouldCreateBrowserSupabaseClient, shouldUsePreview } from "../src/lib/preview/policy.mjs";

test("local preview stays available only in development without Supabase", () => {
  const local = { nodeEnv: "development", supabaseConfigured: false, demoEnabled: false };

  assert.equal(isPreviewAvailable(local), true);
  assert.equal(shouldUsePreview({ ...local, role: null }), true);
  assert.equal(isPreviewAvailable({ ...local, supabaseConfigured: true }), false);
  assert.equal(shouldUsePreview({ ...local, supabaseConfigured: true, role: "operator" }), false);
});

test("production preview is unavailable while its server flag is off", () => {
  const production = { nodeEnv: "production", supabaseConfigured: true, demoEnabled: false };

  assert.equal(isPreviewAvailable(production), false);
  assert.equal(shouldUsePreview({ ...production, role: "operator" }), false);
});

test("production preview requires the flag and a recognized demo role", () => {
  const production = { nodeEnv: "production", supabaseConfigured: true, demoEnabled: true };

  assert.equal(isPreviewAvailable(production), true);
  assert.equal(shouldUsePreview({ ...production, role: null }), false);
  assert.equal(shouldUsePreview({ ...production, role: "store_admin" }), true);
  assert.equal(shouldUsePreview({ ...production, role: "store_staff" }), true);
  assert.equal(shouldUsePreview({ ...production, role: "operator" }), true);
  assert.equal(shouldUsePreview({ ...production, role: "field_agent" }), true);
  assert.equal(shouldUsePreview({ ...production, role: "owner" }), false);
});

test("only safe HTTP methods pass through a demo session", () => {
  for (const method of ["GET", "HEAD", "OPTIONS", "get", "head", "options"]) {
    assert.equal(isReadOnlyPreviewMethod(method), true, `${method} should be safe`);
  }
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "CONNECT", "TRACE"]) {
    assert.equal(isReadOnlyPreviewMethod(method), false, `${method} should be blocked`);
  }
});

test("demo sessions can only read panel pages and the demo entry route", () => {
  assert.equal(isPreviewPagePath("/"), true);
  assert.equal(isPreviewPagePath("/loja/clientes"), true);
  assert.equal(isPreviewPagePath("/operador/fila"), true);
  assert.equal(isPreviewPagePath("/instalar"), true);
  assert.equal(isPreviewPagePath("/rua/agenda"), true);
  assert.equal(isPreviewPagePath("/rua-maliciosa"), false);
  assert.equal(isPreviewPagePath("/previa"), true);
  assert.equal(isPreviewPagePath("/api/cliente/entrar"), false);
  assert.equal(isPreviewPagePath("/auth/confirm"), false);
  assert.equal(isPreviewPagePath("/c/fake-token"), false);
  assert.equal(isPreviewPagePath("/loja-maliciosa"), false);

  assert.equal(isAllowedPreviewRequest("GET", "/loja"), true);
  assert.equal(isAllowedPreviewRequest("POST", "/loja"), false);
  assert.equal(isAllowedPreviewRequest("GET", "/api/cron/notificacoes"), false);
  assert.equal(isAllowedPreviewRequest("GET", "/demo", true), true);
  assert.equal(isAllowedPreviewRequest("GET", "/demo/carne", true), true);
  assert.equal(isAllowedPreviewRequest("GET", "/instalar"), true);
  assert.equal(isAllowedPreviewRequest("POST", "/instalar"), false);
  assert.equal(isAllowedPreviewRequest("GET", "/painel-sw.js"), true);
  assert.equal(isAllowedPreviewRequest("GET", "/painel-offline.html"), true);
  assert.equal(isAllowedPreviewRequest("POST", "/painel-sw.js"), false);
  assert.equal(isAllowedPreviewRequest("GET", "/painel-sw.js/anything"), false);
  assert.equal(isAllowedPreviewRequest("GET", "/demo", false), false);
  assert.equal(isAllowedPreviewRequest("POST", "/demo", true), false);
});

test("browser demo marker matches only its exact cookie name and value", () => {
  assert.equal(hasPreviewBrowserMarker("cmp_preview_browser=1"), true);
  assert.equal(hasPreviewBrowserMarker("other=1; cmp_preview_browser=1; theme=dark"), true);
  assert.equal(hasPreviewBrowserMarker("cmp_preview_browser=0"), false);
  assert.equal(hasPreviewBrowserMarker("not_cmp_preview_browser=1"), false);
});

test("browser Supabase client is unavailable in demo sessions and without configuration", () => {
  assert.equal(shouldCreateBrowserSupabaseClient(true, ""), true);
  assert.equal(shouldCreateBrowserSupabaseClient(true, "cmp_preview_browser=1"), false);
  assert.equal(shouldCreateBrowserSupabaseClient(true, "other=1; cmp_preview_browser=1"), false);
  assert.equal(shouldCreateBrowserSupabaseClient(false, ""), false);
});
