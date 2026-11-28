import "server-only";
import { after } from "next/server";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const PROVIDERS = {
  asaas: "Asaas",
  evolution: "WhatsApp (Evolution)",
  resend: "E-mail (Resend)",
  openai: "OpenAI",
  anthropic: "Anthropic",
} as const;

type Provider = keyof typeof PROVIDERS;

/** Measure each HTTP attempt without storing its destination, headers, body or error details. */
export async function fetchProvider(provider: Provider, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const startedAt = performance.now();
  let ok = false;
  try {
    const response = await fetch(input, init);
    ok = response.ok;
    return response;
  } finally {
    const elapsedMs = Math.round(performance.now() - startedAt);
    const finishedAt = new Date().toISOString();
    const reportFailure = () => logger.warn({ provider }, "Provider metrics unavailable");
    try {
      after(async () => {
        try {
          const admin = createSupabaseAdminClient();
          if (!admin) return;
          const { error } = await admin.rpc("record_provider_request", {
            p_provider: provider,
            p_finished_at: finishedAt,
            p_elapsed_ms: elapsedMs,
            p_ok: ok,
          }).abortSignal(AbortSignal.timeout(2_000));
          if (error) reportFailure();
        } catch {
          reportFailure();
        }
      });
    } catch {
      // This wrapper can also run outside a Next.js request, where there is no after lifecycle.
    }
  }
}
