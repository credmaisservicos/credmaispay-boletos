import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";
import * as activeUnit from "../src/lib/store/active-unit.mjs";

const UNIT = "22222222-2222-4222-8222-22222222abcd";
const LOGIN = `/entrar?erro=sessao&unidade_aviso=${UNIT}`;
const VERIFY = `/entrar/verificar?unidade_aviso=${UNIT}`;
const START = `/inicio?unidade_aviso=${UNIT}`;
const NOTICE = `/unidades/antecipacao-enviada?unidade=${UNIT}`;
const jsx = (type, props) => ({ type, props });
const html = { "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" } };
const props = searchParams => ({ searchParams: Promise.resolve(searchParams) });

class Redirect extends Error {}
const redirect = href => { throw new Redirect(href); };
const redirectsTo = href => error => error instanceof Redirect && error.message === href;
const targets = loadTs("src/lib/auth/payout-notice-target.ts", { "@/lib/store/active-unit.mjs": activeUnit });

function page(path, overrides) {
  return loadTs(path, { ...html, "next/navigation": { redirect }, "@/lib/store/active-unit.mjs": activeUnit,
    "@/lib/auth/payout-notice-target": targets, ...overrides });
}

test("an expired notice retains its unit on the login screen and rejects a repeated UUID", async () => {
  const notice = page("src/app/unidades/antecipacao-enviada/page.tsx", {
    "@/lib/auth/access": { getAccessContext: async () => null, requireRole: async () => redirect("/entrar") },
  }).default;
  await assert.rejects(notice(props({ unidade: UNIT })), redirectsTo(LOGIN));
  await assert.rejects(notice(props({ unidade: [UNIT, UNIT] })), redirectsTo("/entrar"));

  const login = page("src/app/entrar/page.tsx", {
    "@/lib/preview/client": { isPreviewMode: async () => false, isPreviewEntryAvailable: () => false },
    "./login-form": { LoginForm: "LoginForm" }, "./auth-card": { AuthCard: "AuthCard" },
  }).default;
  const retained = async value => (await login(props({ unidade_aviso: value }))).props.children[0].props.unitNoticeId;
  assert.equal(await retained(UNIT.toUpperCase()), UNIT);
  assert.equal(await retained([UNIT, UNIT]), null);
  assert.equal(await retained("https://external.example.invalid"), null);
});

test("the authenticated notice hands the target to the existing authorized unit button", async () => {
  const context = { membership: { active: true, role: "store_staff" } };
  const notice = page("src/app/unidades/antecipacao-enviada/page.tsx", {
    "@/lib/auth/access": { getAccessContext: async () => context, requireRole: async (roles, current) => {
      assert.deepEqual(roles, ["store_admin", "store_staff"]);
      assert.equal(current, context);
    } },
    "@/components/store/unit-select-button": { UnitSelectButton: "UnitSelectButton" },
  }).default;
  const rendered = await notice(props({ unidade: UNIT }));
  const actions = rendered.props.children.find(child => child.type === "section");
  const button = actions.props.children.find(child => child.type === "UnitSelectButton");
  assert.equal(button.type, "UnitSelectButton");
  assert.equal(button.props.unitId, UNIT);
  assert.equal(button.props.destination, "antecipacoes-enviadas");
  assert.equal(button.props.autoSubmit, true);
});

function mount(path, name, values, dependencies, steps) {
  let pending;
  const hooks = {
    useEffect() {}, useRef: () => ({ current: null }), useState: value => [value, () => {}],
    useTransition: () => [false, fn => { pending = fn(); }],
  };
  const Form = page(path, { react: hooks, "lucide-react": {},
    "next/navigation": { useRouter: () => ({ replace: href => steps.push(href), refresh: () => {} }) }, ...dependencies })[name];
  return async () => {
    const originalWindow = globalThis.window;
    const OriginalFormData = globalThis.FormData;
    globalThis.window = { location: { assign: href => steps.push(href) } };
    globalThis.FormData = class { get() { return "123456"; } };
    try {
      await Form(values).props.onSubmit({ preventDefault() {}, currentTarget: {} });
      await pending;
    } finally {
      if (originalWindow === undefined) delete globalThis.window;
      else globalThis.window = originalWindow;
      globalThis.FormData = OriginalFormData;
    }
  };
}

test("password login clears the previous unit before carrying the notice to MFA or start", async () => {
  for (const [level, target] of [
    [{ currentLevel: "aal1", nextLevel: "aal2" }, VERIFY],
    [{ currentLevel: "aal1", nextLevel: "aal1" }, START],
    [null, VERIFY],
  ]) {
    const steps = [];
    await mount("src/app/entrar/login-form.tsx", "LoginForm", { unitNoticeId: UNIT }, {
      "@/lib/store/active-unit.mjs": { clearBrowserUnitSelection: () => steps.push("clear") },
      "@/lib/supabase/client": { supabaseConfigured: true, createSupabaseBrowserClient: () => ({
        auth: { signInWithPassword: async () => ({ error: null }), mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: level }) } },
      }) },
    }, steps)();
    assert.deepEqual(steps, ["clear", target]);
  }
});

test("MFA preserves the notice through renewal and prioritizes the existing step-up", async () => {
  let user = null;
  const verify = page("src/app/entrar/verificar/page.tsx", {
    "@/lib/supabase/server": { createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }) },
    "@/lib/auth/step-up-target": loadTs("src/lib/auth/step-up-target.ts"),
    "./verify-form": { VerifyForm: "VerifyForm" }, "../auth-card": { AuthCard: "AuthCard" },
  }).default;
  await assert.rejects(verify(props({ unidade_aviso: UNIT })), redirectsTo(LOGIN));
  user = { factors: [] };
  await assert.rejects(verify(props({ unidade_aviso: UNIT })), redirectsTo(START));
  user.factors = [{ factor_type: "totp", status: "verified", id: "factor" }];
  const formProps = async params => (await verify(props(params))).props.children.props;
  const dependencies = { "@/lib/supabase/client": { createSupabaseBrowserClient: () => ({
    auth: { mfa: { challengeAndVerify: async () => ({ error: null }) } },
  }) } };
  for (const [params, target] of [
    [{ unidade_aviso: UNIT }, START],
    [{ unidade_aviso: [UNIT, UNIT] }, "/inicio"],
    [{ unidade_aviso: UNIT, confirmar: "1", voltar: "/operador/financeiro" }, "/operador/financeiro"],
    [{ unidade_aviso: UNIT, confirmar: "1", voltar: "https://external.example.invalid" }, "/inicio"],
  ]) {
    const steps = [];
    await mount("src/app/entrar/verificar/verify-form.tsx", "VerifyForm", await formProps(params), dependencies, steps)();
    assert.deepEqual(steps, [target]);
  }
});

test("start resumes a validated notice only for an active store account", async () => {
  let context = { membership: { active: true, role: "store_admin" }, unit: { needsChoice: true } };
  const start = page("src/app/inicio/page.tsx", {
    "@/lib/auth/access": { getAccessContext: async () => context },
    "@/lib/operator/navigation": { operatorHomeHref: (_, query) => {
      assert.deepEqual(query, { filtro: "aberta" });
      return "/operador?filtro=aberta";
    } },
  }).default;
  await assert.rejects(start(props({ unidade_aviso: UNIT })), redirectsTo(NOTICE));
  await assert.rejects(start(props({ unidade_aviso: [UNIT, UNIT] })), redirectsTo("/inicio/matriz"));
  context.membership.role = "store_staff";
  await assert.rejects(start(props({ unidade_aviso: UNIT })), redirectsTo(NOTICE));
  context.membership.role = "operator";
  await assert.rejects(start(props({ unidade_aviso: UNIT, filtro: "aberta" })), redirectsTo("/operador?filtro=aberta"));
  context.membership.role = "field_agent";
  await assert.rejects(start(props({ unidade_aviso: UNIT })), redirectsTo("/rua"));
  context.membership.active = false;
  await assert.rejects(start(props({ unidade_aviso: UNIT })), redirectsTo("/acesso-negado"));
  context = null;
  await assert.rejects(start(props({ unidade_aviso: UNIT })), redirectsTo(LOGIN));
});

test("the notification button resumes an expired session without changing ordinary unit navigation", async () => {
  const action = loadTs("src/app/actions/units.ts", { "@/lib/auth/access": { getAccessContext: async () => null } });
  assert.deepEqual(await action.selectUnitForNavigation(new FormData()), { href: "/entrar" });
  for (const [destination, target] of [["antecipacoes-enviadas", LOGIN], ["financeiro", "/entrar"]]) {
    const steps = [];
    await mount("src/components/store/unit-select-button.tsx", "UnitSelectButton", { destination, unitId: UNIT }, {
      "@/app/actions/units": action,
    }, steps)();
    assert.deepEqual(steps, [target]);
  }
});
