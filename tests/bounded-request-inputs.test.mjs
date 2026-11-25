import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");

test("auth SMS webhook applies a byte limit before parsing or signature validation", () => {
  const route = read("src/app/api/webhooks/auth-sms/route.ts");
  assert.match(route, /readBoundedText\(request,\s*20_000\)/);
  assert.match(route, /BodyTooLargeError/);
  assert.doesNotMatch(route, /request\.text\(\)/);
});

test("payment-link routes validate tokens before reading bounded JSON", () => {
  for (const path of ["src/app/pagar/[token]/pix/route.ts", "src/app/pagar/[token]/pix-lote/route.ts"]) {
    const route = read(path);
    assert.match(route, /readBoundedJson/);
    assert.match(route, /BodyTooLargeError/);
    const tokenCheck = route.indexOf("if (!/^[A-Za-z0-9_-]{43}$/.test(token))");
    assert.ok(tokenCheck >= 0 && tokenCheck < route.indexOf("await readBoundedJson"), path);
    assert.doesNotMatch(route, /request\.json\(\)/);
  }
});
