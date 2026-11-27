import "server-only";
import { requireOperatorPermission } from "@/lib/operator/context";
import { asaasRequest, getBankConfig } from "@/lib/bank/asaas-api";
import { isPreviewMode } from "@/lib/preview/client";

export async function readOperatorBalance(): Promise<{ status: "unconfigured" | "unavailable" } | { status: "available"; cents: number; environment: "sandbox" | "production" }> {
  await requireOperatorPermission("finance");
  if (await isPreviewMode()) return { status: "unconfigured" };
  const config = getBankConfig();
  if (!config) return { status: "unconfigured" };
  try {
    const payload = await asaasRequest(config, "/finance/balance", "GET");
    const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(payload.balance ?? ""));
    if (!match) return { status: "unavailable" };
    const magnitude = Number(match[2]) * 100 + Number((match[3] ?? "").padEnd(2, "0"));
    const cents = match[1] && magnitude !== 0 ? -magnitude : magnitude;
    if (!Number.isSafeInteger(cents)) return { status: "unavailable" };
    return { status: "available", cents, environment: config.environment };
  } catch { return { status: "unavailable" }; }
}
