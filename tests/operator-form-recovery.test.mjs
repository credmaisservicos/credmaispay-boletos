import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import * as modules from "../src/lib/operator-modules.ts";
import { parseMoneyCents } from "../src/lib/ui/money.ts";
import { parseTaskDateTime } from "../src/lib/operator/task-date.ts";
import * as commercial from "../src/lib/commercial-reporting.ts";
import { readSource } from "./_source.mjs";

const require = createRequire(import.meta.url);
function load(path, imports) {
  const js = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => Object.hasOwn(imports, name) ? imports[name] : name.endsWith(".css") ? {} : require(name), module, module.exports);
  return module.exports;
}
const formData = values => { const form = new FormData(); for (const [key, value] of Object.entries(values)) form.set(key, value); return form; };
const id = "00000000-0000-4000-8000-000000000001";
const expense = { id: "", month: "2026-08", category: "administrativo", description: "  Custo digitado  ", amount: "1.250,50", status: "planned", q: "internet", pagina: "2", mes: "2026-08" };
const prospect = { id: "", name: "Loja exemplo", contact: "Contato comercial", owner_id: id, stage: "new", next_contact_on: "2026-11-20", notes: "Texto\ncom duas linhas", filtro: "encerrados", q: "exemplo", pagina: "2" };
const announcement = { title: "Título digitado", body: "Mensagem\ncom parágrafos", audience: "store", store_id: id, segment: "moveis", visible_from: "2026-12-01T10:15", email: "yes" };
const invitation = { email: "Pessoa@exemplo.com.br", operator_role: "finance", filtro: "desativados" };
function actions({ fail = false, preview = false, allowed = true, configured = true, inviteOk = true, operatorRole = "admin" } = {}) {
  const calls = [];
  const client = { rpc: async (name, args) => { calls.push([name, args]); return { data: null, error: fail ? { code: "42501" } : null }; } };
  const imports = {
    "@/lib/provider-observability": { fetchProvider: async () => { throw new Error("Unexpected provider call"); } },
    "next/navigation": { redirect: path => { throw Error(path); } }, "next/cache": { revalidatePath() {} },
    "@/lib/operator/context": { requireOperatorPermission: async permission => { if (!allowed) throw Error("/acesso-negado"); return { client }; } },
    "@/lib/preview/client": { isPreviewMode: async () => preview }, "@/lib/ui/money": { parseMoneyCents }, "@/lib/ui/labels": { todayInBrazil: () => "2026-11-12" }, "@/lib/operator-modules": modules,
    "@/lib/commercial-reporting": { commercialParams: params => Object.fromEntries(Object.entries(params).filter(([, value]) => typeof value === "string")), commercialHiddenParams: commercial.commercialHiddenParams },
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: allowed ? "operator" : "store_admin", operator_role: operatorRole }, client }) },
    "@/lib/auth/step-up": { requireFreshMfa: async () => {} },
    "@/lib/operator/permissions": { operatorCan: role => role === "admin" },
    "@/lib/bank/manual-writeoff": { prepareManualWriteoff: async () => null, releaseManualWriteoff: async () => {} },
    "@/lib/email/layout": { emailLayout: () => "" }, "@/lib/security/document-ref.mjs": { sealDocument: () => "ref" }, "@/lib/operator/task-date": { parseTaskDateTime }, "@/lib/operator/task-links": {}, "@/lib/operator/task-repeat": {},
    "@/lib/auth/invite": { findOrInviteUser: async () => { calls.push(["invite"]); return inviteOk ? { ok: true, userId: id } : { ok: false, reason: "email" }; } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => { calls.push(["admin"]); return configured ? {} : null; } },
  };
  return { calls, ...load("../src/app/actions/operator-modules.ts", imports), ...load("../src/app/actions/operator-tools.ts", imports), ...load("../src/app/actions/operator-team.ts", imports) };
}
const invoke = (action, form) => action.length === 1 ? action(form) : action({}, form);
test("only operator admins can publish store announcements", async () => {
  const analyst = actions({ operatorRole: "analyst" });
  await assert.rejects(invoke(analyst.createAnnouncement, formData(announcement)), /acesso-negado/);
  assert.deepEqual(analyst.calls, []);
});
for (const [action, values] of [["saveOperatorExpense", expense], ["saveOperatorProspect", prospect], ["createAnnouncement", announcement], ["inviteOperator", invitation]]) {
  test(`${action} returns submitted values when storage fails`, async () => {
    const a = actions({ fail: true });
    const result = await invoke(a[action], formData(values));
    assert.ok(result.message);
    for (const [key, value] of Object.entries(values)) if (!["q", "pagina", "mes", "filtro"].includes(key)) assert.equal(result.values[key], value);
  });
  test(`${action} rejects unauthorized callers before writing or using privileged clients`, async () => {
    const a = actions({ allowed: false });
    await assert.rejects(invoke(a[action], formData(values)), /acesso-negado/);
    assert.deepEqual(a.calls, []);
  });
}
test("module validation and preview failures preserve amount, month, notes and chosen owner", async () => {
  const invalid = actions();
  const expenseResult = await invoke(invalid.saveOperatorExpense, formData({ ...expense, amount: "invalid" }));
  assert.equal(expenseResult.values.amount, "invalid");
  assert.equal(expenseResult.values.month, "2026-08");
  const prospectResult = await invoke(invalid.saveOperatorProspect, formData({ ...prospect, next_contact_on: "2026-02-30" }));
  assert.equal(prospectResult.values.notes, prospect.notes);
  assert.equal(prospectResult.values.owner_id, id);
  assert.deepEqual(invalid.calls, []);
  const demo = actions({ preview: true });
  assert.match((await invoke(demo.saveOperatorExpense, formData(expense))).message, /visualização/);
  assert.match((await invoke(demo.saveOperatorProspect, formData(prospect))).message, /visualização/);
  assert.match((await invoke(demo.createAnnouncement, formData(announcement))).message, /visualização/);
  assert.match((await invoke(demo.inviteOperator, formData(invitation))).message, /visualização/);
  assert.deepEqual(demo.calls, []);
});
test("successful module saves redirect with their month and list filters", async () => {
  const a = actions();
  for (const [action, values, path] of [[a.saveOperatorExpense, expense, "/operador/custos"], [a.saveOperatorProspect, prospect, "/operador/prospeccao"]]) {
    await assert.rejects(invoke(action, formData(values)), error => {
      const url = new URL(error.message, "https://test");
      assert.equal(url.pathname, path);
      assert.equal(url.searchParams.get("q"), values.q);
      assert.equal(url.searchParams.get("pagina"), "2");
      if (values.month) assert.equal(url.searchParams.get("mes"), values.month);
      return true;
    });
  }
  assert.equal(a.calls[0][1].p_amount, 125050);
});
test("invalid scheduled dates and unavailable invitations preserve drafts without side effects", async () => {
  const a = actions({ configured: false });
  const result = await invoke(a.createAnnouncement, formData({ ...announcement, visible_from: "2026-02-30T10:00" }));
  assert.equal(result.values.body, announcement.body);
  assert.ok(result.message);
  assert.deepEqual(a.calls, []);
  const invited = await invoke(a.inviteOperator, formData(invitation));
  assert.equal(invited.values.email, invitation.email);
  assert.equal(invited.values.operator_role, "finance");
});
function nodes(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap(item => nodes(item, predicate));
  if (!tree || typeof tree !== "object") return [];
  // Element props such as AdminHeading actions are searched as well as children.
  return [...(predicate(tree) ? [tree] : []), ...Object.values(tree.props ?? {}).flatMap(value => nodes(value, predicate))];
}
for (const [path, component, values, props] of [
  ["custos/expense-form", "ExpenseForm", expense, { month: "2026-11", returnParams: { q: "internet", pagina: "2" } }],
  ["prospeccao/prospect-form", "ProspectForm", prospect, { owners: [{ user_id: id, email: "Admin", active: true, operator_role: "admin" }], currentUser: id, returnParams: { filtro: "encerrados" } }],
  ["comunicados/operator-announcement-composer", "OperatorAnnouncementComposer", announcement, { segments: ["moveis"], stores: [{ id, name: "Loja" }] }],
  ["equipe/invite-form", "OperatorInviteForm", invitation, { view: "desativados" }],
]) {
  test(`${component} renders submitted defaults and an accessible error`, () => {
    const noop = () => {};
    const imports = {
      react: { useActionState: () => [{ values, message: "Erro recuperável" }, noop], useState: initial => [initial, noop], useEffect: noop },
      "next/navigation": { unstable_rethrow: require("next/navigation").unstable_rethrow },
      "@/components/pending-submit": { PendingSubmit: "PendingSubmit" },
      "@/components/operator/admin-form-controls": { AdminSubmit: "AdminSubmit" }, "lucide-react": { Bell: "Bell" },
      "@/app/actions/operator-modules": { saveOperatorExpense: noop, saveOperatorProspect: noop },
      "@/app/actions/operator-tools": { createAnnouncement: noop }, "@/app/actions/operator-team": { inviteOperator: noop },
      "@/lib/operator-modules": modules, "@/lib/operator/permissions": { OPERATOR_ROLE_LABELS: { admin: "Administrador", analyst: "Analista", finance: "Financeiro" } },
      "@/lib/store/registration": { STORE_SEGMENTS: { moveis: "Móveis" } },
      "@/lib/commercial-reporting": { commercialHiddenParams: params => Object.entries(params) },
    };
    const tree = load(`../src/app/operador/${path}.tsx`, imports)[component](props);
    assert.equal(nodes(tree, node => node.props.role === "alert").length, 1);
    for (const [name, value] of Object.entries(values)) {
      if (["id", "q", "pagina", "mes", "filtro"].includes(name)) continue;
      const input = nodes(tree, node => ["input", "select", "textarea"].includes(node.type) && node.props.name === name)[0];
      assert.ok(input, name);
      assert.equal(name === "email" && component === "OperatorAnnouncementComposer" ? input.props.defaultChecked : input.props.defaultValue, name === "email" && component === "OperatorAnnouncementComposer" ? true : value);
    }
  });
  test(`${component} preserves transport-failed drafts and rethrows framework redirects`, async () => {
    let reducer;
    const offline = async () => { throw Error("offline"); };
    const imports = {
      react: { useActionState: action => { reducer = action; return [{}, "submit"]; }, useState: initial => [initial, () => {}], useEffect() {} },
      "next/navigation": { unstable_rethrow: require("next/navigation").unstable_rethrow },
      "@/components/pending-submit": { PendingSubmit: "PendingSubmit" },
      "@/components/operator/admin-form-controls": { AdminSubmit: "AdminSubmit" }, "lucide-react": { Bell: "Bell" },
      "@/app/actions/operator-modules": { saveOperatorExpense: offline, saveOperatorProspect: offline },
      "@/app/actions/operator-tools": { createAnnouncement: offline }, "@/app/actions/operator-team": { inviteOperator: offline },
      "@/lib/operator-modules": modules, "@/lib/operator/permissions": { OPERATOR_ROLE_LABELS: {} },
      "@/lib/store/registration": { STORE_SEGMENTS: {} }, "@/lib/commercial-reporting": commercial,
    };
    const componentFn = load(`../src/app/operador/${path}.tsx`, imports)[component];
    componentFn(props);
    const submitted = { ...values, "$ACTION_ID_sensitive": "internal metadata" };
    const recovered = await reducer({}, formData(submitted));
    assert.ok(recovered.message);
    for (const [name, value] of Object.entries(values)) if (!["q", "pagina", "mes", "filtro"].includes(name)) assert.equal(recovered.values[name], value);
    assert.equal(recovered.values.$ACTION_ID_sensitive, undefined);
    const redirect = Object.assign(Error("framework redirect"), { digest: "NEXT_REDIRECT;replace;/operador;303;" });
    for (const source of ["@/app/actions/operator-modules", "@/app/actions/operator-tools", "@/app/actions/operator-team"]) {
      for (const name of Object.keys(imports[source])) imports[source][name] = async () => { throw redirect; };
    }
    componentFn(props);
    await assert.rejects(reducer({}, formData(values)), error => error === redirect);
  });
}

function callerPage(route, userId, params = {}, role = "admin") {
  const record = route === "custos" ? { id: params.editar, competence: "2026-11-01", category: "administrativo", description: `Registro ${params.editar}`, amount_cents: 10000, status: "planned" } : { id: params.editar, name: `Registro ${params.editar}`, contact: "Contato", owner_id: id, stage: "new", next_contact_on: null, notes: "Notas" };
  const query = { select() { return this; }, eq() { return this; }, in() { return this; }, not() { return this; }, order() { return this; }, limit() { return this; }, range() { return this; }, maybeSingle: async () => ({ data: record, error: null }), then(resolve) { resolve({ data: [], error: null, count: 0 }); } };
  const context = async () => ({
    user: { id: userId }, membership: { operator_role: role },
    client: {
      from() { assert.equal(role, "admin"); return query; },
      rpc: async (name, args) => {
        if (name === "operator_announcement_page") {
          assert.equal(args.p_page, Number(params.pagina ?? 1));
          return { data: { count: 101, page: args.p_page, scheduled: 0, cancelled: 0, read_total: 2, segments: [],
            rows: [{ id, title: "Comunicado QA", body: "Texto QA", audience: "all", target_count: 6, read_count: 2,
              created_at: "2026-11-12T10:00:00Z", visible_from: "2026-11-12T10:00:00Z", cancelled_at: null, notified_at: null }],
          }, error: null };
        }
        return { data: name === "operator_team" && route === "prospeccao" ? [{ user_id: id, email: "Admin", active: true, operator_role: "admin" }] : null, error: null };
      },
    },
  });
  const components = new Proxy({}, { get: (_, name) => name === "__esModule" ? true : String(name) });
  const imports = {
    "next/link": { __esModule: true, default: "Link" }, "lucide-react": components,
    "@/lib/operator/context": { requireOperatorPermission: context, requireOperator: context },
    "@/lib/access-review": { loadAccessReview: async () => null },
    "@/lib/module-exports": { moduleExportHref: () => "/operador/exportar-modulos" },
    "@/components/list-pagination": { positivePage: value => Number(value ?? 1), ListPagination: "ListPagination" },
    "@/lib/queries/batch": load("../src/lib/queries/batch.ts", { "server-only": {} }),
    "@/lib/commercial-reporting": commercial, "@/lib/operator-modules": modules, "@/lib/operator/permissions": { OPERATOR_ROLE_LABELS: {}, operatorCan: role => role === "admin" },
    "@/lib/ui/labels": { todayInBrazil: () => "2026-11-10", formatCents: String, formatDay: String, formatDateTime: String },
    "@/lib/store/registration": { STORE_SEGMENTS: {} },
    "@/lib/ui/dates": { addDays: (day, offset) => new Date(Date.parse(`${day}T12:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10) },
    "@/lib/store/health": load("../src/lib/store/health.ts", {}),
    "@/lib/operator/finance-view": load("../src/lib/operator/finance-view.ts", {}),
  };
  const source = readSource(new URL(`../src/app/operador/${route}/page.tsx`, import.meta.url));
  for (const [, name] of source.matchAll(/from "([^"]+)"/g)) if (!Object.hasOwn(imports, name)) imports[name] = components;
  return load(`../src/app/operador/${route}/page.tsx`, imports).default({ searchParams: Promise.resolve(params) });
}
for (const [route, component] of [["custos", "ExpenseForm"], ["prospeccao", "ProspectForm"]]) {
  test(`${component} callers reset draft identity when changing record, user or new-expense month`, async () => {
    const other = "00000000-0000-4000-8000-000000000002";
    const formFor = async (user, record, month = "2026-11") => {
      const tree = await callerPage(route, user, { editar: record, mes: month });
      return nodes(tree, node => node.type === component && (record ? (node.props.expense ?? node.props.prospect)?.id === record : !node.props.expense && !node.props.prospect))[0];
    };
    const a = await formFor("operator-a", id), b = await formFor("operator-a", other), anotherUser = await formFor("operator-b", id);
    assert.ok(a.key, "the client component, not just its form, must have an identity key");
    assert.notEqual(a.key, b.key);
    assert.notEqual(a.key, anotherUser.key);
    if (route === "custos") assert.notEqual((await formFor("operator-a", undefined, "2026-10")).key, (await formFor("operator-a", undefined, "2026-11")).key);
    // Reuse the failed reducer state only when React would preserve the keyed component.
    let previousKey = a.key, state = { values: { id, description: "Rascunho A", name: "Rascunho A" } };
    const imports = {
      react: { useActionState: () => [state, "submit"] }, "next/navigation": { unstable_rethrow() {} },
      "@/components/pending-submit": { PendingSubmit: "PendingSubmit" }, "@/app/actions/operator-modules": {},
      "@/components/operator/admin-form-controls": { AdminSubmit: "AdminSubmit" },
      "@/lib/operator-modules": modules, "@/lib/commercial-reporting": commercial,
    };
    const render = load(`../src/app/operador/${route}/${route === "custos" ? "expense" : "prospect"}-form.tsx`, imports)[component];
    render(a.props);
    if (b.key !== previousKey) { state = {}; previousKey = b.key; }
    const changed = render(b.props);
    assert.equal(nodes(changed, node => node.type === "input" && node.props.name === "id")[0].props.value, other);
    assert.equal(nodes(changed, node => node.type === "input" && node.props.name === (route === "custos" ? "description" : "name"))[0].props.defaultValue, `Registro ${other}`);
  });
}
test("announcement and invitation callers reset drafts across signed-in operators", async () => {
  for (const [route, component] of [["comunicados", "OperatorAnnouncementComposer"], ["equipe", "TeamInviteForm"]]) {
    const a = nodes(await callerPage(route, "operator-a"), node => node.type === component)[0];
    const b = nodes(await callerPage(route, "operator-b"), node => node.type === component)[0];
    assert.ok(a.key);
    assert.notEqual(a.key, b.key);
  }
});

test("read-only operator receives exact announcement totals and pagination without loading all store options", async () => {
  const tree = await callerPage("comunicados", "operator-a", { pagina: "3" }, "finance");
  assert.equal(nodes(tree, node => node.type === "OperatorAnnouncementComposer").length, 0);
  const [pager] = nodes(tree, node => node.type === "AdminPagination");
  assert.equal(pager.props.count, 101);
  assert.equal(pager.props.page, 3);
  assert.equal(pager.props.href(2), "/operador/comunicados?pagina=2#historico");
});

test("announcement edits and cancellations preserve the validated page and reauthorize the administrator", async () => {
  let role = "admin", fail = false;
  const calls = [];
  const imports = {
    "next/cache": { revalidatePath() {} },
    "next/navigation": { redirect(path) { throw new Error(path); } },
    "@/lib/operator/permissions": { operatorCan: (value, permission) => value === "admin" && permission === "admin" },
    "@/lib/operator/announcement-return": load("../src/lib/operator/announcement-return.ts", {}),
    "@/lib/auth/access": { getAccessContext: async () => ({
      membership: { active: true, role: "operator", operator_role: role },
      client: { rpc: async (name, args) => { calls.push([name, args]); return { error: fail ? { code: "40001" } : null }; } },
    }) },
  };
  for (const path of ["../src/app/actions/admin-management.ts", "../src/app/actions/operator-edits.ts"]) {
    for (const [, name] of readSource(new URL(path, import.meta.url)).matchAll(/from "(@\/[^"]+)"/g)) imports[name] ??= {};
  }
  const { editStoreAnnouncement } = load("../src/app/actions/admin-management.ts", imports);
  const { cancelStoreAnnouncement } = load("../src/app/actions/operator-edits.ts", imports);
  const data = formData({ id, title: "Comunicado QA", body: "Texto de teste", reason: "Motivo de teste", pagina: "2" });
  await assert.rejects(editStoreAnnouncement(data), { message: "/operador/comunicados?editado=1&pagina=2#comunicados-enviados" });
  await assert.rejects(cancelStoreAnnouncement(data), { message: "/operador/comunicados?cancelado=1&pagina=2#comunicados-enviados" });
  fail = true;
  await assert.rejects(editStoreAnnouncement(data), { message: "/operador/comunicados?erro=editar&pagina=2#comunicados-enviados" });
  await assert.rejects(cancelStoreAnnouncement(data), { message: "/operador/comunicados?erro=cancelar&pagina=2#comunicados-enviados" });
  data.set("pagina", "2&loja=outra");
  await assert.rejects(editStoreAnnouncement(data), { message: "/operador/comunicados?erro=editar" });
  assert.equal(calls.length, 5);
  role = "finance";
  await assert.rejects(editStoreAnnouncement(data), { message: "/acesso-negado" });
  await assert.rejects(cancelStoreAnnouncement(data), { message: "/operador/comunicados?erro=permissao" });
  assert.equal(calls.length, 5);
});
test("delivery review returns to its queue, including on a conflicting update", async () => {
  const calls = [];
  let conflict = false;
  const { recoverOperationalDelivery } = load("../src/app/actions/delivery-recovery.ts", {
    "next/navigation": { redirect: path => { throw Error(path); } },
    "next/cache": { revalidatePath() {} },
    "@/lib/operator/context": {
      requireOperatorPermission: async permission => {
        assert.equal(permission, "admin");
        return { client: { rpc: async (name, args) => {
          calls.push([name, args]);
          return { error: conflict ? { code: "40001" } : null };
        } } };
      },
    },
  });
  const values = {
    id, updated_at: "2026-11-20T10:00:00Z", outcome: "sent", note: "Provedor confirmou a aceitação da entrega.",
    confirmed: "yes", filtro: "incertas", pagina: "2",
  };
  await assert.rejects(recoverOperationalDelivery(formData(values)), {
    message: "/operador/entregas?filtro=incertas&pagina=2&atualizada=1",
  });
  assert.equal(calls[0][0], "resolve_operational_delivery");
  assert.equal(calls[0][1].p_outcome, "sent");
  conflict = true;
  await assert.rejects(recoverOperationalDelivery(formData(values)), {
    message: "/operador/entregas?filtro=incertas&pagina=2&erro=alterada",
  });
  await assert.rejects(recoverOperationalDelivery(formData({ ...values, confirmed: "", filtro: "//example.test", pagina: "99999" })), {
    message: "/operador/entregas?erro=dados",
  });
  assert.equal(calls.length, 2);
});
