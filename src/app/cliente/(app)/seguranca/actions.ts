"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { customerRpc, customerToken } from "@/lib/customer/session";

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
