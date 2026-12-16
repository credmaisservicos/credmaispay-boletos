import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(path, imports = {}) {
  const js = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => { if (Object.hasOwn(imports, name)) return imports[name]; if (name === "@/components/operator/admin-settings") return { AdminSettingsForm: ({ children }) => children, AdminImpactSubmit: () => null, AdminRestoreDefaults: function AdminRestoreDefaults() { return null; } }; if (name.startsWith("@/components/operator/admin-")) return new Proxy({}, { get: () => () => null }); return require(name); }, module, module.exports);
  return module.exports;
}
const terms = load("../src/lib/billing/payment-terms.ts");
const preview = load("../src/lib/operator/settings-preview.ts", {
  "@/lib/billing/payment-terms": terms,
  "@/lib/billing/late-charges": load("../src/lib/billing/late-charges.ts"),
  "@/lib/ui/money": load("../src/lib/ui/money.ts"),
});
const labels = load("../src/lib/operator/setting-labels.ts", { "@/lib/ui/labels": { formatCents: cents => String(cents) } });
const history = load("../src/lib/operator/settings-history.ts", { "@/lib/operator/setting-labels": labels });

test("undo waits for confirmation and resubmits the original validated form", () => {
  let pending;
  const { ConfirmButton } = load("../src/app/operador/configuracoes/settings-actions.tsx", {
    "@/components/operator/settings-form": { SettingsSubmitButton: () => null },
    "@/components/confirmation-dialog": { useConfirmation: () => ({ ask: (request) => { pending = request; }, dialog: null }) },
  });
  const undo = ConfirmButton({ children: "Desfazer", message: "Voltar à taxa anterior?" }).props.children[0];
  const submissions = [];
  let valid = false;
  let prevented = false;
  const form = { reportValidity: () => valid, requestSubmit: (button) => submissions.push(button) };
  const button = { form };
  undo.props.onClick({ currentTarget: button, preventDefault: () => { prevented = true; } });
  assert.equal(pending, undefined);
  valid = true;
  undo.props.onClick({ currentTarget: button, preventDefault: () => { prevented = true; } });
  assert.ok(prevented);
  assert.deepEqual(submissions, []);
  assert.equal(pending.detail.props.children, "Voltar à taxa anterior?");
  pending.onConfirm();
  assert.deepEqual(submissions, [button]);
});

test("the fees page restores the commercial default without replacing a stored monthly fee", async () => {
  const named = () => null;
  const settings = { monthly_fee_cents: 14990 };
  const { default: FeesPage } = load("../src/app/operador/configuracoes/tarifas/page.tsx", {
    "@/components/finance-workspace": { FinanceTools: named },
    "@/components/operator/settings-form": { SettingsForm: named },
    "@/app/actions/fees": { savePlatformFees: named },
    "@/lib/operator/context": { requireOperatorPermission: async () => ({ client: {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: settings }) }) }) }),
      rpc: async () => ({ data: [], error: null }),
    } }) },
    "../settings-page-heading": { SettingsPageHeading: named },
    "../settings-actions": { ImpactSubmit: named, RestoreDefaults() {} },
    "@/lib/ui/labels": { formatCents: String, formatDay: String, todayInBrazil: () => "2026-11-26" },
  });
  function elements(node) {
    if (Array.isArray(node)) return node.flatMap(elements);
    if (!node?.props) return [];
    return [node, ...elements(node.props.children)];
  }
  const page = elements(await FeesPage({ searchParams: Promise.resolve({}) }));
  assert.equal(page.find(node => node.props.name === "monthly_fee").props.defaultValue, "149,90");
  assert.equal(page.find(node => node.props.name === "effective_on").props.min, "2026-12-26");
  assert.equal(page.find(node => node.props.name === "effective_on").props.required, true);
  const restore = page.find(node => node.type.name === "AdminRestoreDefaults").props.values;
  assert.equal(restore.monthly_fee, "129,00");
  assert.equal(restore.setup_fee, "99,90");

  delete settings.monthly_fee_cents;
  const fallback = elements(await FeesPage({ searchParams: Promise.resolve({}) }));
  assert.equal(fallback.find(node => node.props.name === "monthly_fee").props.defaultValue, restore.monthly_fee);
});

test("percent fields accept up to two decimals between 0% and 100%", () => {
  assert.equal(preview.parseBps("12,99"), 1299);
  assert.equal(preview.parseBps("5"), 500);
  assert.equal(preview.parseBps("100"), 10000);
  assert.equal(preview.parseBps("100,01"), null);
  assert.equal(preview.parseBps("1,999"), null);
  assert.equal(preview.parseBps(""), null);
  assert.equal(preview.bpsText(1299), "12,99%");
});

test("installment preview uses the same terms as the sale simulator", () => {
  const rows = preview.installmentRows(12, 1299);
  assert.deepEqual(rows.map(row => row.count), [1, 2, 3, 6, 10, 12]);
  const ten = terms.calculateInstallmentTerms({ saleAmountCents: 100_000, entryCents: 0, count: 10, rateBps: 1299 });
  assert.equal(rows.find(row => row.count === 10).installmentCents, ten.installmentCents);
  assert.deepEqual(preview.installmentCounts(7), [1, 2, 3, 6, 7]);
});

test("reminder days: up to five, 1 to 60, sorted and unique", () => {
  assert.deepEqual(preview.parseReminderDays("15, 3, 7, 3"), [3, 7, 15]);
  assert.equal(preview.parseReminderDays("0"), null);
  assert.equal(preview.parseReminderDays("1,2,3,4,5,6"), null);
  assert.deepEqual(preview.parseReminderDays(""), []);
});

test("late charges and commission examples are integer cents", () => {
  const late = preview.lateExample(200, 100);
  assert.equal(late.feeCents, 200);
  assert.equal(late.interestCents, 100);
  assert.equal(late.totalCents, 10_300);
  assert.deepEqual(preview.commissionExample(500), { commissionCents: 5_000, storeReceivesCents: 95_000 });
});

test("agreement offers keep only parts at or above the minimum", () => {
  const options = preview.offerOptions(6, 5_000);
  assert.deepEqual(options.map(option => option.count), [1, 2, 3, 4, 5, 6]);
  assert.equal(preview.offerOptions(6, 10_000).at(-1).count, 3);
  assert.deepEqual(preview.offerOptions(3, 5_000)[0], { count: 1, partCents: 30_000 });
});

test("month grid pads the first week and lists every day", () => {
  const grid = preview.monthGrid("2026-11");
  assert.equal(grid.filter(Boolean).length, 30);
  assert.equal(grid.indexOf("2026-11-01"), 0);
  assert.equal(preview.monthGrid("2026-12").indexOf("2026-12-01"), 2);
});

test("section history picks the newest change that touched the section and can be undone only for listed settings", () => {
  const events = [
    { id: "3", actor_id: "a", created_at: "2026-11-12T10:00:00Z", details: { notice_text: { de: "x", para: "y" } } },
    { id: "2", actor_id: "b", created_at: "2026-11-11T10:00:00Z", details: { commission_rate_bps: { de: 500, para: 400 }, trial_days: { de: 30, para: 15 } } },
    { id: "1", actor_id: "b", created_at: "2026-11-10T10:00:00Z", details: { require_operator_mfa: { de: false, para: true } } },
  ];
  const fees = history.latestSectionChange(events, ["commission_rate_bps", "monthly_fee_cents"]);
  assert.equal(fees.id, "2");
  assert.deepEqual(fees.differences.map(([key]) => key), ["commission_rate_bps"]);
  assert.equal(fees.revertible, true);
  assert.equal(history.latestSectionChange(events, ["require_operator_mfa"]).revertible, false);
  assert.equal(history.latestSectionChange(events, ["late_fee_bps"]), null);
});
