import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { apiEnvironment } from "@/lib/store/api-auth";

const hexKey = /^[0-9a-f]{64}$/;
const encrypted = /^v1\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{86})\.([A-Za-z0-9_-]{22})$/;
const associatedData = (unitId: string, endpointId: string) => Buffer.from(`store-webhook:v1:${unitId.toLowerCase()}:${endpointId.toLowerCase()}`);

export function storeWebhookKey() {
  const env = process.env;
  const value = env.STORE_WEBHOOK_ENCRYPTION_KEY ?? "";
  return env.STORE_WEBHOOKS_ENABLED === "true" && hexKey.test(value) && apiEnvironment(env.NEXT_PUBLIC_SUPABASE_URL ?? "")
    ? Buffer.from(value, "hex") : null;
}

export function createStoreWebhookSecret(key: Buffer, unitId: string, endpointId: string) {
  const secret = randomBytes(32).toString("hex");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: 16 });
  cipher.setAAD(associatedData(unitId, endpointId));
  const bytes = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const box = ["v1", nonce.toString("base64url"), bytes.toString("base64url"), cipher.getAuthTag().toString("base64url")].join(".");
  return { secret, box };
}

export function readStoreWebhookSecret(key: Buffer, unitId: string, endpointId: string, box: string) {
  const parts = encrypted.exec(box);
  if (!parts) return null;
  try {
    const [, nonce, bytes, tag] = parts;
    const cipher = createDecipheriv("aes-256-gcm", key, Buffer.from(nonce, "base64url"), { authTagLength: 16 });
    cipher.setAAD(associatedData(unitId, endpointId));
    cipher.setAuthTag(Buffer.from(tag, "base64url"));
    const secret = Buffer.concat([cipher.update(Buffer.from(bytes, "base64url")), cipher.final()]).toString("utf8");
    return hexKey.test(secret) ? secret : null;
  } catch { return null; }
}
