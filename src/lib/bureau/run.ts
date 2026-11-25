import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BureauError, bureauConfigured, createBureauConsultation, getBureauConsultation, listBureauItems } from "@/lib/bureau/ecredpro";
import { bureauStorePrice } from "@/lib/bureau/items";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isPreviewMode } from "@/lib/preview/client";

export type PendingConsultation = {
  id: string; provider_id: string | null; provider_request_started_at: string | null; items: string[]; item_prices: Record<string, { provider: number; store: number }>; created_at: string; status: string; error_code: string | null;
};
const PENDING_COLUMNS = "id, provider_id, provider_request_started_at, items, item_prices, created_at, status, error_code";
const ageMs = (iso: string) => Date.now() - new Date(iso).getTime();

/** Refreshes the cached catalog (prices) when older than a day, or always with force. Client: admin or operator admin session. */
export async function syncBureauCatalog(client: SupabaseClient, force = false): Promise<"fresh" | "updated" | "not_configured" | "failed"> {
  if (!bureauConfigured()) return "not_configured";
  if (!force) {
    const { data } = await client.from("bureau_items").select("updated_at").eq("active", true).order("updated_at", { ascending: true }).limit(1).maybeSingle();
    if (data && ageMs(data.updated_at) < 86_400_000) return "fresh";
  }
  try {
    const items = await listBureauItems();
    if (!items.length) return "failed";
    const { error } = await client.rpc("sync_bureau_items", { p_items: items });
    if (error) { logger.warn({ code: error.code }, "bureau catalog sync failed"); return "failed"; }
    return "updated";
  } catch (caught) {
    logger.warn({ code: caught instanceof BureauError ? caught.code : "unknown" }, "bureau catalog fetch failed");
    return "failed";
  }
}

/**
 * Sends a consultation already debited and recorded by the database (start_*_consultation, with the user session) to the
 * provider. Only a definitive provider rejection refunds. An ambiguous POST stays reserved for reconciliation.
 */
export async function submitConsultation(id: string): Promise<{ ok: true } | { ok: false; code: string }> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, code: "not_configured" };
  const { data: row } = await admin.from("bureau_consultations").select("id, document, cep, items, status, provider_id, reused_from").eq("id", id).maybeSingle();
  // Answered from a saved result (database reuse): nothing to ask the provider.
  if (row?.reused_from && row.status === "concluido") return { ok: true };
  if (!row) return { ok: false, code: "not_pending" };
  if (row.status !== "processando" || row.provider_id) return { ok: true };
  const callRpc = admin.rpc as unknown as (this: typeof admin, name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code: string } | null }>;
  let claim: { data: unknown; error: { code: string } | null };
  try {
    claim = await callRpc.call(admin, "claim_bureau_consultation_submission", { p_id: id });
  } catch {
    return { ok: false, code: "claim_failed" };
  }
  if (claim.error) {
    logger.error({ code: claim.error.code, consultation: id }, "bureau provider request claim failed");
    return { ok: false, code: "claim_failed" };
  }
  if (claim.data !== true) return { ok: true };
  const preserveUncertainSubmission = async (code: string, providerId: string | null = null, sandbox = false) => {
    try {
      const { data, error } = await admin.rpc("mark_bureau_submission_uncertain", {
        p_id: id, p_provider_id: providerId, p_sandbox: sandbox,
      });
      if (error || data !== true) logger.error({ code: error?.code ?? "not_marked", consultation: id }, "bureau submission needs manual reconciliation");
    } catch {
      logger.error({ consultation: id }, "bureau submission needs manual reconciliation");
    }
    logger.error({ consultation: id, code }, "bureau provider request outcome is uncertain; store credit remains reserved");
    return { ok: false as const, code: "submission_uncertain" };
  };
  const failSubmittedRequest = async (code: string) => {
    try {
      const { error } = await admin.rpc("finish_consultation", {
        p_id: id, p_status: "erro", p_results: null, p_provider_cost_cents: 0, p_failed_items: [], p_error_code: code,
      });
      if (error) logger.error({ code: error.code, consultation: id }, "bureau submission failure deferred to cron recovery");
    } catch {
      logger.error({ consultation: id }, "bureau submission failure deferred to cron recovery");
    }
    return { ok: false as const, code };
  };
  let knownProviderId: string | null = null;
  let providerSandbox = false;
  try {
    const created = await createBureauConsultation({ documento: row.document, itens: row.items, cep: row.cep });
    knownProviderId = created.id;
    providerSandbox = created.sandbox;
    const { error } = await admin.rpc("attach_consultation_provider", { p_id: id, p_provider_id: created.id, p_sandbox: created.sandbox });
    if (error) {
      logger.error({ code: error.code, consultation: id }, "bureau provider id not attached");
      return await preserveUncertainSubmission("provider_attach_failed", created.id, created.sandbox);
    }
    return { ok: true };
  } catch (caught) {
    const code = caught instanceof BureauError ? caught.code : "unknown";
    logger.warn({ consultation: id, code }, "bureau consultation request failed");
    const status = caught instanceof BureauError ? caught.status : 0;
    const definiteRejection = caught instanceof BureauError && (code === "not_configured" || [400, 401, 403, 404, 422, 429].includes(status));
    return definiteRejection ? await failSubmittedRequest(code) : await preserveUncertainSubmission(code, knownProviderId, providerSandbox);
  }
}

/** Reads the provider result of a pending consultation and finishes it once (refunds in the database). Admin client only. */
export async function refreshConsultation(admin: SupabaseClient, row: PendingConsultation) {
  if (row.status !== "processando") return row.status;
  const fail = async (code: string) => {
    await admin.rpc("finish_consultation", { p_id: row.id, p_status: "erro", p_results: null, p_provider_cost_cents: 0, p_failed_items: [], p_error_code: code });
    return "erro";
  };
  if (!row.provider_id) {
    const submissionStartedAt = row.provider_request_started_at ?? row.created_at;
    if (ageMs(submissionStartedAt) > 120_000 && row.error_code !== "provider_submission_uncertain") {
      const { error } = await admin.rpc("mark_bureau_submission_uncertain", { p_id: row.id, p_provider_id: null, p_sandbox: false });
      if (error) logger.error({ code: error.code, consultation: row.id }, "bureau uncertain submission could not be marked");
      else logger.error({ consultation: row.id }, "bureau submission outcome requires operator reconciliation");
    }
    return "processando";
  }
  let result;
  try {
    result = await getBureauConsultation(row.provider_id);
  } catch (caught) {
    // 429, timeouts and 5xx are retried on the next refresh; a consultation unknown to the provider fails.
    const code = caught instanceof BureauError ? caught.code : "unknown";
    if (caught instanceof BureauError && caught.status === 404) return fail("nao_encontrada");
    if (ageMs(row.created_at) > 30 * 60_000) return fail(code);
    return "processando";
  }
  if (result.status === "processando") return ageMs(row.created_at) > 30 * 60_000 ? fail("tempo_esgotado") : "processando";
  if (result.status === "erro") return fail("erro_provedor");

  const failed = [...new Set(result.resultados.filter((item) => item.erro).map((item) => item.item))].filter((code) => row.items.includes(code));
  const providerCost = row.items.filter((code) => !failed.includes(code)).reduce((sum, code) => sum + Number(row.item_prices[code]?.provider ?? 0), 0);
  let results: unknown = result.resultados;
  if (JSON.stringify(results).length > 1_800_000) results = result.resultados.map((item) => ({ ...item, dados: { aviso: "Resultado grande demais; use o PDF." } }));
  const { error } = await admin.rpc("finish_consultation", {
    p_id: row.id, p_status: "concluido", p_results: results, p_provider_cost_cents: providerCost, p_failed_items: failed, p_error_code: null,
  });
  if (error) { logger.error({ code: error.code, consultation: row.id }, "bureau finish failed"); return "processando"; }
  return "concluido";
}

/**
 * Page refresh of one consultation. The row is read with the caller's session first (RLS proves access); only then
 * the service role finishes it.
 */
export async function refreshOwnConsultation(client: SupabaseClient, id: string) {
  const { data: row } = await client.from("bureau_consultations").select(PENDING_COLUMNS).eq("id", id).maybeSingle<PendingConsultation>();
  if (!row) return null;
  if (row.status !== "processando" || !bureauConfigured() || await isPreviewMode()) return row.status;
  const admin = createSupabaseAdminClient();
  return admin ? refreshConsultation(admin, row) : row.status;
}

/**
 * Catalog for the pages: refreshes the cached prices with the service role when older than 24 h (provider catalog
 * only, no user data), then reads it with the caller's session, with the markup. Falls back to the last cached prices.
 */
export async function loadBureauCatalog(client: SupabaseClient) {
  const preview = await isPreviewMode();
  const admin = preview ? null : createSupabaseAdminClient();
  if (admin) await syncBureauCatalog(admin);
  const [{ data: items, error: itemsError }, { data: settings, error: settingsError }] = await Promise.all([
    client.from("bureau_items").select("code, name, price_cents, documents, requires_cep, updated_at").eq("active", true).order("price_cents"),
    client.from("platform_settings").select("bureau_markup_bps, bureau_store_enabled, bureau_default_items, bureau_quick_items, bureau_full_items").eq("singleton", true).maybeSingle(),
  ]);
  const markupBps = Number(settings?.bureau_markup_bps ?? 5000);
  const loadError = Boolean(itemsError || settingsError || !settings);
  const list = (loadError ? [] : items ?? []).map((item) => ({ ...item, price_cents: Number(item.price_cents), store_cents: bureauStorePrice(Number(item.price_cents), markupBps) }));
  const updatedAt = list.map((item) => item.updated_at).sort().at(-1) ?? null;
  return { items: list, markupBps, loadError, preview, storeEnabled: !loadError && settings?.bureau_store_enabled !== false, defaultItems: (settings?.bureau_default_items ?? []) as string[],
    bundles: [{ name: "Análise rápida", items: (settings?.bureau_quick_items ?? []) as string[] }, { name: "Completa", items: (settings?.bureau_full_items ?? []) as string[] }], updatedAt, configured: bureauConfigured() && !preview };
}

export { PENDING_COLUMNS };
