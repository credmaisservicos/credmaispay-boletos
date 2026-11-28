import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const migrations = new URL("../supabase/migrations/", import.meta.url);

function latestFunctionBody(name) {
  let body;
  for (const file of readdirSync(migrations).filter((file) => file.endsWith(".sql")).sort()) {
    const sql = readFileSync(new URL(file, migrations), "utf8");
    const start = new RegExp(`create\\s+(?:or\\s+replace\\s+)?function\\s+public\\.${name}\\b`, "ig");
    for (const match of sql.matchAll(start)) {
      const definition = sql.slice(match.index);
      const delimiter = definition.match(/\bas\s+(\$[a-z_]*\$)/i)?.[1];
      if (!delimiter) continue;
      const bodyStart = definition.indexOf(delimiter) + delimiter.length;
      const bodyEnd = definition.indexOf(delimiter, bodyStart);
      if (bodyEnd !== -1) body = definition.slice(bodyStart, bodyEnd);
    }
  }
  assert.ok(body, `no definition found for public.${name}`);
  return body.toLowerCase();
}

test("payout claims lock active sales before payout rows and keep cancellation serialized", () => {
  const individual = latestFunctionBody("claim_store_payouts");
  const individualSaleLock = individual.indexOf("for update of sa");
  const individualPayoutLock = individual.indexOf("for update of p");
  assert.ok(individualSaleLock >= 0, "individual claim must lock its sales");
  assert.ok(individualSaleLock < individualPayoutLock, "individual claim must lock sales before payouts");
  assert.match(
    individual,
    /where p\.id = c\.id and p\.status = 'pending' and p\.batch_id is null\s+and exists\s*\(\s*select 1 from public\.sales sa where sa\.id = p\.sale_id and private\.store_payout_sendable\(sa,p\)\s*\)/,
    "individual claim must revalidate the sale while updating the payout",
  );

  const batch = latestFunctionBody("claim_store_payout_batches");
  const stableSaleLock = batch.search(/order by sa\.id\s+for update of sa/);
  const batchPayoutLock = batch.indexOf("for update of p");
  assert.ok(stableSaleLock >= 0, "batch claim must lock sales in stable ID order");
  assert.ok(stableSaleLock < batchPayoutLock, "batch claim must lock sales before payout rows");
  const batchActiveCheck = batch.indexOf("not private.store_payout_sendable(sa,p)", batchPayoutLock);
  const batchProcessing = batch.indexOf("set status = 'processing'", batchPayoutLock);
  assert.ok(batchActiveCheck > batchPayoutLock, "batch claim must revalidate locked sales");
  assert.ok(batchActiveCheck < batchProcessing, "batch claim must validate sales before processing");

  const cancellation = latestFunctionBody("cancel_sale");
  const cancellationSaleLock = cancellation.indexOf("from public.sales where id = p_sale_id for update");
  const cancellationStatusCheck = cancellation.indexOf("v_sale.status <> 'active'");
  assert.ok(cancellationSaleLock >= 0, "sale cancellation must lock its sale");
  assert.ok(cancellationSaleLock < cancellationStatusCheck, "cancellation must validate status under the sale lock");
});
