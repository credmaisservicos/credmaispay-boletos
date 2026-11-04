"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { CUSTOMER_COOKIE, customerRpc, customerToken } from "@/lib/customer/session";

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

/** Customer disconnects one of the own devices (the database checks the session and that the device is theirs). */
export async function revokeSession(formData: FormData) {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  const id = z.uuid().safeParse(String(formData.get("id") ?? ""));
  if (!id.success) redirect("/cliente/seguranca");
  const result = await customerRpc<string>("customer_session_revoke", { p_token: token, p_id: id.data });
  if (formData.get("current") === "1" || result === "invalid_session") {
    (await cookies()).delete(CUSTOMER_COOKIE);
    redirect("/cliente");
  }
  revalidatePath("/cliente/seguranca");
  redirect("/cliente/seguranca?saiu=1");
}
