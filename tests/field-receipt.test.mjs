import assert from "node:assert/strict";
import test from "node:test";
import { fieldReceiptName, issueFieldReceipt, readFieldReceipt } from "../src/lib/security/field-receipt.mjs";

const agent = "cb72099a-ab51-40bc-9b2e-37d3144d9853";
const reference = "123e4567-e89b-12d3-a456-426614174000";
const token = "A".repeat(43);
const options = { now: 1_800_000_000_000, secret: "qa-only" };

test("a street receipt can be reopened by the submitting account", () => {
  const receipt = issueFieldReceipt(agent, reference, token, options);
  assert.equal(readFieldReceipt(receipt, agent, reference, options), token);
  assert.match(fieldReceiptName(reference), /^[a-z_0-9-]+$/);
});

test("street receipts are bound to account, reference, content and expiry", () => {
  const receipt = issueFieldReceipt(agent, reference, token, options);
  assert.equal(readFieldReceipt(receipt, "other-agent", reference, options), null);
  assert.equal(readFieldReceipt(receipt, agent, agent, options), null);
  assert.equal(readFieldReceipt(receipt.replace(token, "B".repeat(43)), agent, reference, options), null);
  assert.equal(readFieldReceipt(receipt, agent, reference, { ...options, now: options.now + 30 * 60_000 }), null);
  assert.equal(readFieldReceipt("short", agent, reference, options), null);
});
