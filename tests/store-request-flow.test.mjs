import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { HELP_GUIDES } from "../src/lib/support-knowledge.mjs";
import { readSource } from "./_source.mjs";

const read = (path) => readSource(new URL(`../${path}`, import.meta.url));

test("store request page shows the action result under the header, before the conversation", () => {
  const detail = read("src/app/loja/solicitacoes/[id]/page.tsx");
  const header = detail.indexOf("</header>");
  const chat = detail.indexOf("<ApplicationChat");
  for (const marker of ['erro === "entrada-uncertain"', "{cancelado &&", "{query.transferida &&"]) {
    const at = detail.indexOf(marker);
    assert.ok(at > header && at < chat, `${marker} appears between the header and the chat`);
  }
});

test("store request list labels a cancelled entry and redoes expired approvals with the proposed values", () => {
  const list = read("src/app/loja/solicitacoes/page.tsx");
  assert.match(list, /entry_status === "cancelled"\) return \{ text: "Entrada cancelada", pending: false \}/);
  assert.match(list, /canSell && \(status === "expired" \|\| row\.status === "rejected" \|\| row\.status === "cancelled"\)\s+\? \{ href: `\$\{newForCustomer\}\$\{row\.customer_id\}&refazer=\$\{row\.id\}/);
});

test("support guides open existing store pages", () => {
  for (const [key, guide] of Object.entries(HELP_GUIDES)) {
    const path = guide.href.split(/[?#]/)[0];
    assert.ok(existsSync(new URL(`../src/app${path}/page.tsx`, import.meta.url)), `${key} points to ${guide.href}, which has no page`);
  }
});
