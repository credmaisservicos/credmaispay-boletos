import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const fingerprint = (byte) => Array(32).fill(byte).join(":");
const customer = fingerprint("AA");
const store = fingerprint("7C");
const legacy = fingerprint("49");
const route = (env) => loadTs("src/app/.well-known/assetlinks.json/route.ts", {}, env).GET();

test("each Android app receives its own signing fingerprints", async () => {
  const response = route({ ANDROID_CLIENTE_APP_SHA256: `${customer.toLowerCase()},invalid,${customer}`,
    ANDROID_LOJA_APP_SHA256: store, ANDROID_APP_SHA256: legacy });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /^application\/json/);
  const body = await response.json();
  assert.deepEqual(body.map((entry) => entry.target), [
    { namespace: "android_app", package_name: "com.sejacredmais.cliente", sha256_cert_fingerprints: [customer] },
    { namespace: "android_app", package_name: "com.sejacredmais.loja", sha256_cert_fingerprints: [store] },
  ]);
  assert.ok(body.every(({ relation }) => relation[0] === "delegate_permission/common.handle_all_urls"));
});

test("legacy shared configuration still works, and an explicit empty value can disable it", async () => {
  assert.equal((await route({ ANDROID_APP_SHA256: legacy }).json()).length, 3);
  assert.deepEqual(await route({ ANDROID_APP_SHA256: legacy, ANDROID_LOJA_APP_SHA256: "" }).json(), []);
  assert.deepEqual(await route({}).json(), []);
});
