import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("network stock actions validate input and leave authorization to the database", () => {
  const actions = read("src/app/actions/network-stock.ts");
  assert.match(actions, /quantity: z\.coerce\.number\(\)\.int\(\)\.min\(1\)\.max\(10000\)/);
  assert.match(actions, /parsed\.data\.from === parsed\.data\.to\) redirect/);
  assert.match(actions, /requireStoreCan\("estoque_movimentar"\)[\s\S]*finish_stock_transfer/);
  const sql = read("supabase/migrations/202611280513_network_stock_transfers.sql");
  assert.match(sql, /if v_available < p_quantity then raise exception 'insufficient stock'/);
  assert.match(sql, /create policy stock_transfers_unit_read[\s\S]*store_can\('estoque_ler'\)/);
});

test("the unit stock page lists only transfers still on the way and gates the buttons", () => {
  const page = read("src/app/loja/produtos/estoque/page.tsx");
  assert.match(page, /from\("stock_transfers"\)[\s\S]*\.eq\("status", "em_transito"\)/);
  assert.match(page, /\{canMove && <ConfirmAction action=\{finishUnitStockTransfer\}/);
});
