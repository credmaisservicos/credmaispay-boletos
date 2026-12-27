"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { CUSTOMER_COOKIE, CUSTOMER_COOKIE_OPTIONS, LEGACY_CUSTOMER_COOKIE, customerRpc, customerToken } from "@/lib/customer/session";
import { CUSTOMER_OFFLINE_COOKIE, CUSTOMER_OFFLINE_COOKIE_OPTIONS } from "@/lib/customer/offline-code";
import { vapidPublicKey } from "@/lib/push/send";
import { TRANSFER_CONSENT_VERSION } from "@/lib/store/customer-network-transfer";

async function revokeSessionWithGo(backendURL: string, token: string, id: string): Promise<string | null> {
  let target: URL;
  try {
    const base = new URL(backendURL);
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) return null;
    target = new URL("/api/actions/customer/revoke-session", base);
  } catch {
    return null;
  }
  try {
    const response = await fetch(target, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ id }),
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (response.status === 401) return "invalid_session";
    if (response.status >= 500) return null;
    if (!response.ok) return "invalid";
    const result: unknown = await response.json();
    return result && typeof result === "object" && "result" in result && typeof result.result === "string" ? result.result : null;
  } catch {
    return null;
  }
}

/** Changes push timing only; the database derives the CPF from the validated customer session. */
export async function setPushReminderPreference(_previousState: string | null, formData: FormData): Promise<string> {
  const token = await customerToken();
  if (!token || !vapidPublicKey()) return "unavailable";
  const days = z.enum(["1", "3", "7"]).safeParse(formData.get("days_before"));
  if (!days.success) return "invalid";
  const result = await customerRpc<string>("customer_set_push_pref", { p_token: token, p_days_before: Number(days.data) });
  if (result === "invalid_session") redirect("/cliente");
  if (result !== "ok") return result === "invalid" ? "invalid" : "unavailable";
  revalidatePath("/cliente/seguranca");
  return "ok";
}

/** Customer files an LGPD request (access, correction, deletion, consent withdrawal); the database checks the session and limits. */
export async function requestLgpd(formData: FormData) {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  const kind = String(formData.get("kind") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 2000);
  const result = await customerRpc<string>("customer_lgpd_request", { p_token: token, p_kind: kind, p_note: note || null });
  if (result === "invalid_session") redirect("/cliente");
  revalidatePath("/cliente/seguranca");
  redirect(`/cliente/seguranca?lgpd=${result ?? "invalid"}#lgpd`);
}

export async function respondToCustomerTransfer(formData: FormData) {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  const path = "/cliente/seguranca";
  const id = z.uuid().safeParse(formData.get("transfer"));
  const decision = z.enum(["accept", "decline"]).safeParse(formData.get("decision"));
  if (!id.success || !decision.success || formData.get("version") !== String(TRANSFER_CONSENT_VERSION) ||
    (decision.data === "accept" && formData.get("agree") !== "yes")) redirect(`${path}?transferencia=invalid#transferencias`);
  const result = await customerRpc<string>("respond_customer_network_transfer", {
    p_token: token, p_transfer_id: id.data, p_accept: decision.data === "accept", p_version: TRANSFER_CONSENT_VERSION,
  });
  if (result === "invalid_session") redirect("/cliente");
  const code = z.enum(["consented", "declined", "invalid", "unavailable"]).safeParse(result);
  revalidatePath(path);
  redirect(`${path}?transferencia=${code.success ? code.data : "error"}#transferencias`);
}

/** Customer disconnects one of the own devices (the database checks the session and that the device is theirs). */
export async function revokeSession(formData: FormData) {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  const id = z.uuid().safeParse(String(formData.get("id") ?? ""));
  if (!id.success) redirect("/cliente/seguranca");
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  const result = backendURL
    ? (await revokeSessionWithGo(backendURL, token, id.data)) ?? await customerRpc<string>("customer_session_revoke", { p_token: token, p_id: id.data })
    : await customerRpc<string>("customer_session_revoke", { p_token: token, p_id: id.data });
  const gone = result === "ok" || result === "not_found";
  if (result === "invalid_session" || (gone && formData.get("current") === "1")) {
    const jar = await cookies();
    jar.set(CUSTOMER_COOKIE, "", { ...CUSTOMER_COOKIE_OPTIONS, maxAge: 0 });
    jar.set(LEGACY_CUSTOMER_COOKIE, "", { ...CUSTOMER_COOKIE_OPTIONS, maxAge: 0 });
    jar.set(CUSTOMER_OFFLINE_COOKIE, "", { ...CUSTOMER_OFFLINE_COOKIE_OPTIONS, maxAge: 0 });
    redirect("/cliente");
  }
  if (!gone) redirect("/cliente/seguranca?erro=1");
  revalidatePath("/cliente/seguranca");
  redirect("/cliente/seguranca?saiu=1");
}
