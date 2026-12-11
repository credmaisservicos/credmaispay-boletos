import "server-only";
import { createHash, createHmac } from "node:crypto";
import { isIP } from "node:net";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getServerSupabaseConfig } from "@/lib/supabase/env";
import type { ApiKeyScope } from "@/lib/store/api-keys";

const credential = /^Bearer (cmp_(live|test)_[A-Za-z0-9_-]{43})$/i;
const result = z.discriminatedUnion("result", [
  z.object({ result: z.literal("ok"), store_id: z.uuid(), key_id: z.uuid() }),
  z.object({ result: z.literal("unauthorized") }),
  z.object({ result: z.literal("forbidden") }),
  z.object({ result: z.literal("limited"), retry_after: z.number().int().positive().max(90000) }),
  z.object({ result: z.literal("unavailable") }),
]);

export function apiEnvironment(supabaseUrl: string) {
  const environment = process.env.STORE_API_ENVIRONMENT;
  if (environment !== "test" && environment !== "live") return null;
  try {
    const url = new URL(process.env.APP_URL ?? "");
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    const database = new URL(supabaseUrl);
    // Staging replaces the built public URL, so identify production by its hostname.
    const productionDatabase = ["api.sejacredmais.com", "api.credcompras.com"].includes(database.hostname);
    const qaStore = url.hostname.startsWith("qa-") && url.hostname === process.env.STORE_HOST?.toLowerCase();
    if (environment === "test") return !productionDatabase && (local || url.origin === "https://staging.sejacredmais.com" || qaStore) ? environment : null;
    const productionStoreOrigins = [process.env.STORE_HOST, ...(process.env.STORE_HOST_ALIASES ?? "").split(",")]
      .filter((host): host is string => Boolean(host?.trim())).map(host => `https://${host.trim().toLowerCase()}`);
    return productionDatabase && database.protocol === "https:" && !database.port
      && productionStoreOrigins.includes(url.origin) ? environment : null;
  } catch {
    return null;
  }
}

export async function authorizeStoreApi(request: Request, scope: ApiKeyScope) {
  const config = getServerSupabaseConfig();
  const environment = config && apiEnvironment(config.url);
  if (!environment) return { kind: "unavailable" } as const;
  const match = credential.exec(request.headers.get("authorization") ?? "");
  if (!match || match[2] !== environment) return { kind: "unauthorized" } as const;
  const address = request.headers.get("cf-connecting-ip")?.trim() ?? "";
  const version = address.includes("%") ? 0 : isIP(address);
  const secret = config?.secretKey;
  if (!version || !secret) return { kind: "unavailable" } as const;
  const normalized = version === 6 ? new URL(`http://[${address}]/`).hostname.slice(1, -1) : address;
  const admin = createSupabaseAdminClient();
  if (!admin) return { kind: "unavailable" } as const;
  try {
    const { data, error } = await admin.rpc("authorize_store_api_request", {
      p_key_hash: createHash("sha256").update(match[1]).digest("hex"),
      p_origin_hash: createHmac("sha256", secret).update(`store-api-origin:${normalized}`).digest("hex"),
      p_environment: environment,
      p_scope: scope,
    });
    const parsed = result.safeParse(data);
    if (error || !parsed.success) return { kind: "unavailable" } as const;
    if (parsed.data.result === "ok") return { kind: "ok", storeId: parsed.data.store_id, keyId: parsed.data.key_id } as const;
    if (parsed.data.result === "limited") return { kind: "limited", retryAfter: parsed.data.retry_after } as const;
    return { kind: parsed.data.result } as const;
  } catch {
    return { kind: "unavailable" } as const;
  }
}
