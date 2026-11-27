"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { REPURCHASE_CONSENT_ANCHOR, REPURCHASE_CONSENT_VERSION } from "@/lib/customer/repurchase-consent";
import { customerRpc, customerToken } from "@/lib/customer/session";

const path = "/cliente/seguranca";
const settingsUrl = (code: string) => `${path}?recompra=${code}#${REPURCHASE_CONSENT_ANCHOR}`;

export async function setCustomerRepurchaseConsent(form: FormData) {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  const unit = z.uuid().safeParse(form.get("unidade"));
  const revision = z.string().regex(/^\d{1,10}$/).transform(Number).pipe(z.number().int().max(2147483646)).safeParse(form.get("revisao"));
  const decision = z.enum(["grant", "revoke"]).safeParse(form.get("decisao"));
  if (!unit.success || !revision.success || !decision.success || form.get("versao") !== String(REPURCHASE_CONSENT_VERSION)
    || (decision.data === "grant" && form.get("aceite") !== "sim")) redirect(settingsUrl("invalid"));
  const result = await customerRpc<string>("customer_set_repurchase_consent", {
    p_token: token, p_store_id: unit.data, p_version: REPURCHASE_CONSENT_VERSION,
    p_expected_revision: revision.data, p_allowed: decision.data === "grant",
  });
  if (result === "invalid_session") redirect("/cliente");
  const outcome = z.enum(["granted", "revoked", "stale", "unavailable", "invalid"]).safeParse(result);
  if (outcome.success) revalidatePath(path);
  redirect(settingsUrl(outcome.success ? outcome.data : "error"));
}
