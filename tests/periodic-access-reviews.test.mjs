import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadAccessReview } from "../src/lib/access-review.ts";

const source = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("the review reminder uses the scoped server result and handles outages", async () => {
  const state = { reviewed_at: null, due_at: null, due: true };
  const rpc = async (name, args) => {
    assert.equal(name, "access_review_status");
    assert.deepEqual(args, { p_area: "store" });
    return { data: state };
  };
  assert.deepEqual(await loadAccessReview({ rpc }, "store"), state);
  assert.equal(await loadAccessReview({ rpc: async () => { throw Error("offline"); } }, "operator"), null);
  assert.equal(await loadAccessReview({ rpc: async () => ({ data: { due: 1 } }) }, "operator"), null);
});

test("both team pages expose the reminder without replacing permission controls", () => {
  const counts = source("lib/nav-counts.ts");
  assert.match(counts, /"\/operador\/equipe": review\?\.due \? 1 : 0/);
  assert.match(counts, /"\/loja\/equipe": review\?\.due \? 1 : 0/);
  assert.match(source("app/operador/equipe/page.tsx"), /loadAccessReview\(client, "operator"\)/);
  assert.match(source("app/operador/equipe/page.tsx"), /title="Revisar acessos"/);
  assert.match(source("app/loja/equipe/page.tsx"), /(?:<AccessReviewCard client=\{client\} area="store"|loadAccessReview\(client, "store"\))/);
  assert.match(source("app/actions/access-review.ts"), /data\.get\("confirm"\) !== "yes"/);
});
