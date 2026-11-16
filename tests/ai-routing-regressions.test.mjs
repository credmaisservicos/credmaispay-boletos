import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("credit review uses one configured model and ignores cron request model overrides", () => {
  const route = read("src/app/api/cron/analise-ia/route.ts");
  const review = read("src/lib/ai/credit-review.ts");
  assert.doesNotMatch(route, /body\?\.model|readBoundedJson|isReviewModel/);
  assert.doesNotMatch(review, /AI_REVIEW_FALLBACK_MODEL/);
  assert.match(route, /aiReviewConfigured\(\)/);
  assert.match(review, /async function askModel/);
  assert.match(review, /isReviewModel\(AI_REVIEW_MODEL\)/);
});

test("Anthropic requests do not enable automatic model fallback", () => {
  const review = read("src/lib/ai/credit-review.ts");
  assert.doesNotMatch(review, /server-side-fallback|fallbacks\s*:/);
  assert.match(review, /client\.beta\.messages\.create\(\{\s*model,/);
});
