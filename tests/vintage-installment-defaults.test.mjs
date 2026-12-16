import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import * as zod from "zod";
import * as activeUnit from "../src/lib/store/active-unit.mjs";
import { loadTs } from "./_ts-module.mjs";

const store = randomUUID(), seller = randomUUID();
const segments = { STORE_SEGMENTS: { otica: "Ótica", oficina: "Oficina" } };
const vintage = loadTs("src/lib/operator/vintage.ts", { zod, "@/lib/store/active-unit.mjs": activeUnit, "@/lib/store/registration": segments });
const config = { loja: store, segmento: "otica", vendedor: seller };
const row = { month: "2026-09-01", sales: 2, financed_cents: 4000, paid_cents: 1000, late30_cents: 500,
  late60_cents: 200, late90_cents: 0, first_observed: 2, first_late: 1, first_unverified: 0,
  second_observed: 0, second_late: 0, second_unverified: 1 };

test("vintage fees require a real observed base, and invalid scoped filters cannot become all stores", () => {
  assert.deepEqual(vintage.readVintageFilter(config), { store, seller, segment: "otica", valid: true });
  assert.equal(vintage.readVintageFilter({ ...config, segmento: "unknown" }).valid, false);
  assert.equal(vintage.readVintageFilter({ ...config, loja: [store, seller] }).valid, false);
  assert.equal(vintage.vintageDefaultRate(0, 0), null);
  assert.equal(vintage.vintageDefaultRate(0, 1), "0%");
  assert.equal(vintage.vintageDefaultRate(1, 3), "33,3%");
  assert.equal(vintage.readVintageRows([{ ...row, first_late: 3 }]), null);
  assert.deepEqual(vintage.readVintageRows([{ ...row, first_late: "1", financed_cents: "4000" }]), [row]);
  assert.equal(vintage.readVintageRows([{ ...row, first_late: "9007199254740993" }]), null);
});

function setup(role) {
  const calls = [];
  const { default: Page } = loadTs("src/app/operador/safra/page.tsx", {
    "react/jsx-runtime": { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    "@/components/ui": { ErrorNote: "ErrorNote" }, "@/components/operator/admin-csv-button": { AdminCsvButton: "AdminCsvButton" },
    "@/components/operator/count-up": { CountUp: "CountUp" },
    "@/lib/operator/context": { requireOperator: async () => ({ membership: { operator_role: role }, client: { rpc: async (name, args) => {
      calls.push([name, args]); return { data: [row] };
    } } }) },
    "@/lib/operator/permissions": loadTs("src/lib/operator/permissions.ts"), "@/lib/operator/vintage": vintage,
    "@/lib/queries/operator-stores": { loadOperatorStoreOptions: async () => ({ data: [{ id: store, name: "Loja QA" }], error: null }) },
    "@/lib/queries/batch": { selectAllPages: async () => ({ data: [{ user_id: seller, full_name: "Vendedor QA" }], error: null }) },
    "@/lib/store/registration": segments, "@/lib/ui/labels": { formatCents: String },
  });
  return { calls, render: (params = config) => Page({ searchParams: Promise.resolve(params) }) };
}

function descendants(node) {
  if (Array.isArray(node)) return node.flatMap(descendants);
  return typeof node === "object" && node ? [node, ...descendants(node.props?.children), ...descendants(node.props?.actions)] : [];
}

test("selected segment and agent reach both reports and only finance exports their shared rows", async () => {
  const app = setup("finance");
  const nodes = descendants(await app.render());
  assert.deepEqual(app.calls, [["vintage_installment_defaults", { p_store_id: store, p_segment: "otica", p_agent_id: seller }]]);
  const csv = nodes.find(node => node.type === "AdminCsvButton").props.rows;
  assert.deepEqual(csv[1].slice(4), ["5,00", "2,00", "0,00", "50%", "2", "1", "0", "", "0", "0", "1"]);
  assert.ok(nodes.some(node => node.props?.children === "Sem base observada"));
  assert.equal(descendants(await setup("analyst").render()).some(node => node.type === "AdminCsvButton"), false);
  const malformed = setup("admin");
  await malformed.render({ ...config, vendedor: "invalid" });
  assert.deepEqual(malformed.calls, []);
});
