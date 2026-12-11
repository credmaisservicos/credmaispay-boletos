import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const config = readFileSync(new URL("../deploy/sandbox/supabase.toml", import.meta.url), "utf8");

test("sandbox Auth redirects stay within the QA hosts and local development", () => {
  assert.match(config, /^site_url = "https:\/\/qa-loja\.credcompras\.com"$/m);
  const match = config.match(/^additional_redirect_urls\s*=\s*(\[[\s\S]*?\])/m);
  assert.ok(match, "Auth redirect allowlist is present");
  const redirects = JSON.parse(match[1].replace(/,\s*\]/, "]"));
  assert.deepEqual(redirects, [
    "https://qa.credcompras.com/**",
    "https://qa-admin.credcompras.com/**",
    "https://qa-loja.credcompras.com/**",
    "https://qa-cliente.credcompras.com/**",
    "http://127.0.0.1:3100/**",
    "http://localhost:3100/**",
  ]);
  assert.ok(redirects.every(url => !/https:\/\/(?:credcompras\.com|admin\.credcompras\.com|loja\.credcompras\.com|cliente\.credcompras\.com)\//.test(url)));
});
