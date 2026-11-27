import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const endpoint = "https://webhooks.example.invalid/inbox?version=1";
const secret = "73".repeat(32);
const body = '{"event":"qa","cidade":"São Paulo"}';
const address4 = "8.8.8.8";
const address6 = "2606:4700::1111";
const dnsError = code => Object.assign(new Error("DNS fixture"), { code });

function setup({ addresses4 = [address4], addresses6 = [], status = 204, headers = {}, chunks = [], stallResponse = false, transportError } = {}) {
  const dns = [], requests = [];
  let cancelled = 0;
  class Resolver {
    pending = [];
    async resolve4(name) { return this.resolve(name, addresses4, 4); }
    async resolve6(name) { return this.resolve(name, addresses6, 6); }
    async resolve(name, response, family) {
      dns.push([name, family]);
      if (response === "pending") return new Promise((_, reject) => this.pending.push(reject));
      if (typeof response === "string") throw dnsError(response);
      return response;
    }
    cancel() {
      cancelled++;
      for (const reject of this.pending) reject(dnsError("ECANCELLED"));
    }
  }
  const request = (options, receive) => {
    const connection = new EventEmitter();
    connection.end = (payload, encoding) => {
      requests.push({ options, payload, encoding });
      options.signal.addEventListener("abort", () => connection.emit("error", new Error("connection aborted")), { once: true });
      if (transportError) {
        queueMicrotask(() => connection.emit("error", transportError));
        return;
      }
      if (stallResponse) return;
      const response = Object.assign(Readable.from(chunks), { statusCode: status, headers });
      queueMicrotask(() => receive(response));
    };
    return connection;
  };
  const transport = loadTs("src/lib/store/webhook-transport.ts", {
    "server-only": {},
    "node:dns/promises": { Resolver },
    "node:https": { request },
  });
  return { ...transport, dns, requests, cancellations: () => cancelled };
}

test("only normalized HTTPS on port 443 with a public literal or a DNS name can be registered", () => {
  const { normalizeStoreWebhookUrl: normalize } = setup();
  assert.equal(normalize("HTTPS://WEBHOOKS.EXAMPLE.INVALID.:443/inbox?version=1"), endpoint);
  assert.equal(normalize("https://" + address4), "https://" + address4 + "/");
  assert.equal(normalize("https://[" + address6 + "]/sink"), "https://[" + address6 + "]/sink");
  for (const value of [
    "http://webhooks.example.invalid/", "https://webhooks.example.invalid:8443/",
    "https://member:credential@webhooks.example.invalid/", "https://webhooks.example.invalid/inbox#section",
    "https://webhooks.example.invalid/inbox\n", "https://localhost/", "https://127.0.0.1/",
    "https://[::1]/", "https://webhooks.example.invalid/" + "a".repeat(2048),
  ]) assert.equal(normalize(value), null, value);
});

test("IPv4 and IPv6 special-use, reserved and mapped addresses are unavailable as webhook destinations", async () => {
  for (const address of ["0.0.0.0", "10.0.0.1", "100.64.0.1", "127.0.0.1", "169.254.1.1", "172.16.0.1",
    "192.0.0.1", "192.0.2.1", "192.168.1.1", "198.18.0.1", "198.51.100.1", "203.0.113.1", "224.0.0.1", "240.0.0.1",
    "::", "::1", "::ffff:8.8.8.8", "64:ff9b::808:808", "100::1", "2001:db8::1", "2002::1",
    "2620:4f:8000::1", "3fff::1", "fc00::1", "fe80::1", "ff02::1"]) {
    const literal = address.includes(":") ? "[" + address + "]" : address;
    const transport = setup();
    assert.equal(transport.normalizeStoreWebhookUrl("https://" + literal + "/"), null, address);
    assert.equal(await transport.validateStoreWebhookDestination("https://" + literal + "/"), false, address);
    assert.deepEqual(transport.requests, []);
    assert.deepEqual(transport.dns, []);
  }
});

test("every DNS answer must be public and DNS errors fail closed", async () => {
  for (const [options, error] of [
    [{ addresses4: [address4, "192.168.1.1"], addresses6: [address6] }, "invalid_destination"],
    [{ addresses4: [address4], addresses6: ["fd00::1"] }, "invalid_destination"],
    [{ addresses4: [address4], addresses6: "SERVFAIL" }, "dns_failed"],
    [{ addresses4: [], addresses6: "ENODATA" }, "dns_failed"],
    [{ addresses4: [address6], addresses6: "ENODATA" }, "invalid_destination"],
  ]) {
    const app = setup(options);
    assert.equal(await app.validateStoreWebhookDestination(endpoint), false);
    assert.deepEqual(await app.sendStoreWebhook({ url: endpoint, body, secret }), { ok: false, status: null, error });
    assert.deepEqual(app.dns, [["webhooks.example.invalid", 4], ["webhooks.example.invalid", 6],
      ["webhooks.example.invalid", 4], ["webhooks.example.invalid", 6]]);
    assert.equal(app.requests.length, 0);
  }
});

test("the POST uses the vetted IP and retains the original TLS and HTTP identity", async (t) => {
  t.mock.method(Date, "now", () => 1700000000999);
  const app = setup({ addresses6: [address6] });
  assert.equal(await app.validateStoreWebhookDestination(endpoint), true);
  assert.deepEqual(await app.sendStoreWebhook({ url: endpoint, body, secret }), { ok: true, status: 204 });
  assert.equal(app.requests.length, 1);
  assert.equal(app.dns.length, 4);
  const { options, payload, encoding } = app.requests[0];
  assert.equal(options.hostname, address4);
  assert.equal(options.family, 4);
  assert.equal(options.port, 443);
  assert.equal(options.servername, "webhooks.example.invalid");
  assert.equal(options.rejectUnauthorized, true);
  assert.equal(options.agent, false);
  assert.equal(options.headers.Host, "webhooks.example.invalid");
  assert.equal(options.headers["Content-Type"], "application/json");
  assert.equal(options.headers["Content-Length"], Buffer.byteLength(body, "utf8"));
  assert.equal(options.method, "POST");
  assert.equal(options.path, "/inbox?version=1");
  assert.equal(payload, body);
  assert.equal(encoding, "utf8");
  const expected = createHmac("sha256", secret).update("1700000000." + body, "utf8").digest("hex");
  assert.equal(options.headers["X-CredMaisPay-Signature"], "t=1700000000,v1=" + expected);
  assert.ok(Object.values(options.headers).every(header => !String(header).includes(secret)));
});

test("IPv6-only destinations work and redirects finish without a second connection", async () => {
  const app = setup({ addresses4: "ENODATA", addresses6: [address6], status: 302, headers: { location: "https://other.example.invalid/" } });
  assert.deepEqual(await app.sendStoreWebhook({ url: endpoint, body, secret }), { ok: false, status: 302, error: "remote_rejected" });
  assert.deepEqual(app.dns, [["webhooks.example.invalid", 4], ["webhooks.example.invalid", 6]]);
  assert.equal(app.requests.length, 1);
  assert.equal(app.requests[0].options.hostname, address6);
  assert.equal(app.requests[0].options.family, 6);
});

test("signature input is rejected before DNS and the raw body is signed without normalizing it", async () => {
  const app = setup();
  for (const invalid of ["", "a".repeat(63), "A".repeat(64), "z".repeat(64), secret + "\n", [secret]]) {
    assert.deepEqual(await app.sendStoreWebhook({ url: endpoint, body, secret: invalid }), { ok: false, status: null, error: "invalid_secret" });
    assert.throws(() => app.signStoreWebhook(body, invalid, 1700000000), /invalid webhook signature inputs/i);
  }
  assert.throws(() => app.signStoreWebhook(body, secret, 1.5), /invalid webhook signature inputs/i);
  assert.notEqual(app.signStoreWebhook(body, secret, 1700000000), app.signStoreWebhook(body + "\n", secret, 1700000000));
  assert.deepEqual(app.requests, []);
  assert.deepEqual(app.dns, []);
});

test("transport errors reveal only the application error code", async () => {
  const app = setup({ transportError: new Error("fixture certificate identity details") });
  assert.deepEqual(await app.sendStoreWebhook({ url: endpoint, body, secret }), { ok: false, status: null, error: "connection_failed" });
});

test("the response is bounded for streamed and declared bodies", async () => {
  const cases = [
    { chunks: [Buffer.alloc(32768), Buffer.alloc(32769)] },
    { headers: { "content-length": "65537" } },
  ];
  for (const details of cases) {
    const app = setup({ status: 200, ...details });
    assert.deepEqual(await app.sendStoreWebhook({ url: endpoint, body, secret }), { ok: false, status: 200, error: "response_too_large" });
  }
});

test("the same total deadline cancels DNS or a stalled TLS/HTTP response", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const resolver = setup({ addresses4: "pending", addresses6: [address6] });
  let awaiting = resolver.sendStoreWebhook({ url: endpoint, body, secret });
  t.mock.timers.tick(5000);
  assert.deepEqual(await awaiting, { ok: false, status: null, error: "timeout" });
  assert.ok(resolver.cancellations() > 0);
  assert.equal(resolver.requests.length, 0);

  const network = setup({ stallResponse: true });
  awaiting = network.sendStoreWebhook({ url: "https://" + address4 + "/inbox", body, secret });
  await new Promise(queueMicrotask);
  t.mock.timers.tick(5000);
  assert.deepEqual(await awaiting, { ok: false, status: null, error: "timeout" });
  assert.equal(network.requests.length, 1);
  assert.equal(network.requests[0].options.signal.aborted, true);
});
