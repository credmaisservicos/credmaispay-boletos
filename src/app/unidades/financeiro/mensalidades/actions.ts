"use server";

import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { closeGroupedFeePayment, issueGroupedFeePayment } from "@/lib/bank/store-fee-batch";

const PATH = "/unidades/financeiro/mensalidades";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function updateGroupedFeePayment(form: FormData) {
  const { client, user } = await requireRole(["store_admin"]);
  await requireFreshMfa(client, PATH);
  const operation = form.get("operation");
  const batch = form.get("batch");
  if (operation === "issue") {
    const selected = form.getAll("fees");
    const ids = selected.filter((id): id is string => typeof id === "string" && UUID.test(id));
    if (ids.length !== selected.length || ids.length < 2 || ids.length > 50) redirect(PATH + "?resultado=invalid");
    redirect(PATH + "?resultado=" + await issueGroupedFeePayment(client, ids));
  }
  if (typeof batch !== "string" || !UUID.test(batch) || (operation !== "resume" && operation !== "close")) {
    redirect(PATH + "?resultado=invalid");
  }
  const result = operation === "close"
    ? await closeGroupedFeePayment(client, batch, user.id)
    : await issueGroupedFeePayment(client, batch);
  redirect(PATH + "?resultado=" + result);
}
