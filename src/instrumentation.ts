import type { Instrumentation } from "next";

/**
 * Server errors go to the failure history (job "app"), and the health check alerts on them. Only the route pattern,
 * kind and digest are kept: the message and the path can carry tokens or personal data.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const digest = typeof error === "object" && error !== null && "digest" in error ? String(error.digest) : "";
  try {
    const { createSupabaseAdminClient } = await import("@/lib/supabase/admin");
    await createSupabaseAdminClient()?.rpc("record_heartbeat", { p_job: "app", p_ok: false, p_error: `${context.routeType} ${context.routePath} ${digest}`.trim().slice(0, 200) });
  } catch { /* reporting must never fail the request */ }
};
