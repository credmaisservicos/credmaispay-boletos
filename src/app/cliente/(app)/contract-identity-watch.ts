import { createVisibleTask } from "@/lib/ui/visible-task.mjs";

export type IdentityStatus = "checking" | "collect" | "expired" | "no_document" | "pending_review" | "paused"
  | "unavailable" | "closed" | "invalid_session" | "not_required" | "ready";

function readState(ok: boolean, payload: { state?: unknown; error?: unknown } | null): IdentityStatus {
  if (!ok) return payload?.error === "invalid_session" || payload?.error === "closed" ? payload.error : "unavailable";
  switch (payload?.state) {
    case "collect": case "expired": case "no_document": case "pending_review": case "not_required": case "ready":
      return payload.state;
    default: return "unavailable";
  }
}

/** A new capture starts its own window. Only the session API can release the signature. */
export function watchContractIdentity(saleId: string, update: (state: IdentityStatus) => void) {
  if (navigator.onLine === false) {
    const offline = setTimeout(() => update("unavailable"), 0);
    return () => clearTimeout(offline);
  }
  let inFlight: AbortController | undefined;
  let stopped = false;
  let pending = false;
  const polling = createVisibleTask(async () => {
    const controller = new AbortController();
    inFlight = controller;
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await fetch(`/api/cliente/aceite/identidade?sale_id=${encodeURIComponent(saleId)}`, {
        cache: "no-store", signal: controller.signal,
      });
      const state = readState(response.ok, await response.json());
      if (stopped) return;
      pending = state === "pending_review";
      if (!pending) stop();
      update(state);
    } catch {
      if (stopped) return;
      stop();
      update("unavailable");
    } finally {
      clearTimeout(timeout);
      inFlight = undefined;
    }
  }, {
    immediate: true, everyMs: 10_000, expiresAt: Date.now() + 240_000,
    onExpire() { stop(); update(pending ? "paused" : "unavailable"); },
  });
  function stop() {
    stopped = true;
    polling.stop();
    inFlight?.abort();
  }
  return stop;
}
