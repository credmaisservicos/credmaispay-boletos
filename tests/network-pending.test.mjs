import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { NETWORK_PENDING_KINDS, networkPendingDetail, networkPendingKind } from "../src/lib/store/network-pending.mjs";
import { readSource } from "./_source.mjs";

test("every pending kind ranked by the database has a label and a destination the unit button accepts", () => {
  const sql = readFileSync(new URL("../supabase/migrations/202611280512_network_pending.sql", import.meta.url), "utf8");
  const ranked = sql.match(/array_position\(array\[([^\]]+)\]/)[1].match(/'([a-z_]+)'/g).map((kind) => kind.slice(1, -1));
  assert.deepEqual(ranked, Object.keys(NETWORK_PENDING_KINDS));
  const button = readSource(new URL("../src/components/store/unit-select-button.tsx", import.meta.url));
  for (const { destination } of Object.values(NETWORK_PENDING_KINDS)) assert.match(button, new RegExp(`"${destination}"`));
  assert.equal(networkPendingKind("unknown"), null);
  assert.equal(networkPendingKind("__proto__"), null);
});

test("pending details count Brasília calendar days", () => {
  assert.equal(networkPendingDetail({ kind: "contract_pending", since: "2026-11-27T02:30:00Z" }, "2026-11-28"), "Há 2 dia(s)");
  assert.equal(networkPendingDetail({ kind: "contract_pending", since: "2026-11-28T03:30:00Z" }, "2026-11-28"), "Desde hoje");
  assert.equal(networkPendingDetail({ kind: "approval_expiring", since: null, extra: 0 }, "2026-11-28"), "A aprovação vence hoje");
  assert.equal(networkPendingDetail({ kind: "installments_overdue", since: "2026-11-25T03:00:00Z", extra: 2 }, "2026-11-28"), "2 parcela(s) · a mais antiga venceu há 3 dia(s)");
});

test("the unit opens the support ticket only from a validated record id", () => {
  assert.match(readSource(new URL("../src/app/actions/units.ts", import.meta.url)), /if \(destination === "suporte" && recordId\) href = `\/loja\/suporte\/\$\{recordId\}`;/);
});
