import "server-only";

import { createHmac } from "node:crypto";
import { Resolver } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";

export const STORE_WEBHOOK_SIGNATURE_HEADER = "X-CredMaisPay-Signature";
const timeoutMs = 5_000;
const maxResponseBytes = 65_536;
const secretPattern = /^[0-9a-f]{64}$/;
const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const invalidUrlCharacter = /[\\#\s\p{Cc}]/u;

// IANA special-purpose address registries and IPv4 multicast. For IPv6, start
// with global unicast and exclude the special-purpose ranges inside that block.
const reserved = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.31.196.0", 24], ["192.52.193.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["192.175.48.0", 24], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) reserved.addSubnet(network, prefix, "ipv4");
for (const [network, prefix] of [
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["2620:4f:8000::", 48], ["3ffe::", 16], ["3fff::", 20],
] as const) reserved.addSubnet(network, prefix, "ipv6");
const globalUnicast6 = new BlockList();
globalUnicast6.addSubnet("2000::", 3, "ipv6");

type Address = { address: string; family: 4 | 6 };
type DestinationCode = "invalid_destination" | "dns_failed";
type DeliveryError = DestinationCode | "invalid_secret" | "timeout" | "connection_failed" | "response_too_large" | "remote_rejected";
export type StoreWebhookResult = { ok: true; status: number } | { ok: false; status: number | null; error: DeliveryError };

class DestinationError extends Error {
  constructor(readonly code: DestinationCode) { super(code); }
}

function isPublicAddress({ address, family }: Address) {
  if (isIP(address) !== family || address.includes("%")) return false;
  return family === 4 ? !reserved.check(address, "ipv4")
    : globalUnicast6.check(address, "ipv6") && !reserved.check(address, "ipv6");
}

function rawHostname(url: URL) {
  return url.hostname.startsWith("[") ? url.hostname.slice(1, -1) : url.hostname;
}

export function normalizeStoreWebhookUrl(value: string): string | null {
  if (typeof value !== "string" || value.length > 2048 || !/^https:\/\//i.test(value) || invalidUrlCharacter.test(value)) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
  const hostname = rawHostname(url).replace(/\.$/, "");
  const family = isIP(hostname);
  if (family === 4 || family === 6) {
    if (!isPublicAddress({ address: hostname, family })) return null;
  } else {
    if (hostname.length > 253 || !hostname.includes(".") || hostname.split(".").some(label => !dnsLabel.test(label))) return null;
    url.hostname = hostname;
  }
  return url.href.length <= 2048 ? url.href : null;
}

async function withDeadline<T>(operation: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try { return await operation(controller.signal); } finally { clearTimeout(timer); }
}

async function addressRecords(pending: Promise<string[]>, family: Address["family"]): Promise<Address[]> {
  try {
    return (await pending).map(address => ({ address, family }));
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "ENODATA") return [];
    throw new DestinationError("dns_failed");
  }
}

async function resolveAddress(url: URL, signal: AbortSignal): Promise<Address> {
  const hostname = rawHostname(url);
  const family = isIP(hostname);
  if (family === 4 || family === 6) return { address: hostname, family };

  const resolver = new Resolver();
  const cancel = () => resolver.cancel();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    const [ipv4, ipv6] = await Promise.all([
      addressRecords(resolver.resolve4(hostname), 4),
      addressRecords(resolver.resolve6(hostname), 6),
    ]);
    const addresses = [...ipv4, ...ipv6];
    if (!addresses.length) throw new DestinationError("dns_failed");
    if (addresses.some(address => !isPublicAddress(address))) throw new DestinationError("invalid_destination");
    return addresses[0];
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
  }
}

export async function validateStoreWebhookDestination(value: string): Promise<boolean> {
  const normalized = normalizeStoreWebhookUrl(value);
  if (!normalized) return false;
  return withDeadline(async (signal) => {
    try {
      await resolveAddress(new URL(normalized), signal);
      return !signal.aborted;
    } catch { return false; }
  });
}

function isSigningSecret(secret: unknown): secret is string {
  return typeof secret === "string" && secretPattern.test(secret);
}

export function signStoreWebhook(body: string, secret: string, timestamp: number): string {
  if (!isSigningSecret(secret) || !Number.isSafeInteger(timestamp) || timestamp < 0) {
    throw new Error("Invalid webhook signature inputs");
  }
  const mac = createHmac("sha256", secret).update(`${timestamp}.`, "utf8").update(body, "utf8").digest("hex");
  return `t=${timestamp},v1=${mac}`;
}

function failed(error: DeliveryError, status: number | null = null): StoreWebhookResult {
  return { ok: false, status, error };
}

function post(url: URL, target: Address, body: string, signature: string, signal: AbortSignal): Promise<StoreWebhookResult> {
  const hostname = rawHostname(url);
  return new Promise((resolve, reject) => {
    // Dial the vetted literal directly. Preserve the original name for TLS and HTTP.
    const outgoing = request({
      hostname: target.address, family: target.family, port: 443, path: url.pathname + url.search, method: "POST",
      servername: isIP(hostname) ? "" : hostname, rejectUnauthorized: true, agent: false, signal, maxHeaderSize: 8192,
      headers: {
        Host: url.host,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body, "utf8"),
        [STORE_WEBHOOK_SIGNATURE_HEADER]: signature,
      },
    }, response => {
      const status = response.statusCode ?? null;
      response.once("error", reject);
      if (status === null || status < 200 || status >= 300) {
        resolve(failed("remote_rejected", status));
        response.destroy();
        return;
      }
      if (Number(response.headers["content-length"]) > maxResponseBytes) {
        resolve(failed("response_too_large", status));
        response.destroy();
        return;
      }
      let bytes = 0;
      response.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > maxResponseBytes) {
          resolve(failed("response_too_large", status));
          response.destroy();
        }
      });
      response.once("end", () => resolve({ ok: true, status }));
      response.once("close", () => {
        if (!response.complete) reject(new Error("Incomplete webhook response"));
      });
    });
    outgoing.once("error", reject);
    outgoing.end(body, "utf8");
  });
}

/** Re-resolve and pin the address on each attempt. Only the signed JSON is transmitted. */
export async function sendStoreWebhook({ url, body, secret }: { url: string; body: string; secret: string }): Promise<StoreWebhookResult> {
  const normalized = normalizeStoreWebhookUrl(url);
  if (!normalized) return failed("invalid_destination");
  if (!isSigningSecret(secret)) return failed("invalid_secret");
  const destination = new URL(normalized);
  return withDeadline(async (signal) => {
    try {
      const target = await resolveAddress(destination, signal);
      signal.throwIfAborted();
      const signature = signStoreWebhook(body, secret, Math.floor(Date.now() / 1000));
      return await post(destination, target, body, signature, signal);
    } catch (error) {
      return failed(signal.aborted ? "timeout" : error instanceof DestinationError ? error.code : "connection_failed");
    }
  });
}
