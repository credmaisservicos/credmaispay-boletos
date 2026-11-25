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

test("AI review remains disabled until a model is explicitly configured", () => {
  const review = read("src/lib/ai/credit-review.ts");
  const cron = read("deploy/cron.sh");
  assert.match(review, /process\.env\.AI_REVIEW_MODEL\?\.trim\(\)\s*\?\?\s*""/);
  assert.doesNotMatch(cron, /\[ -n "\$MODEL" \] \|\| MODEL=/);
});

test("Anthropic requests do not enable automatic model fallback", () => {
  const review = read("src/lib/ai/credit-review.ts");
  assert.doesNotMatch(review, /server-side-fallback|fallbacks\s*:/);
  assert.match(review, /client\.beta\.messages\.create\(\{\s*model,/);
});

test("OpenAI requests do not persist the response as application state", () => {
  const review = read("src/lib/ai/credit-review.ts");
  assert.match(review, /client\.responses\.create\(\{\s*model,\s*store: false,/);
});

test("a failed document or identity read stops the AI review and releases its claim", () => {
  const route = read("src/app/api/cron/analise-ia/route.ts");
  assert.match(route, /const \{ data: rows, error: rowsError \} = await admin\.from\("application_documents"\)[\s\S]*if \(rowsError\) throw new ReviewContextLoadError/);
  assert.match(route, /error: inputError/);
  assert.match(route, /error: identityError/);
  assert.match(route, /if \(inputError \|\| identityError\) throw new ReviewContextLoadError/);
  assert.match(route, /if \(caught instanceof ReviewContextLoadError\) releaseClaim = true/);
});
