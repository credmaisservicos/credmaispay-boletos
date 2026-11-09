"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOperator, requireOperatorPermission } from "@/lib/operator/context";
import { decisionInput, followupInput } from "@/lib/case-followup.mjs";

export async function decideCase(data: FormData) {
  const { client } = await requireOperatorPermission("finance");
  const input = decisionInput(Object.fromEntries(data));
  if (!input) redirect("/operador/atendimentos?erro=1");
  const path = `/operador/renegociacoes/${input.id}`;
  const { data: result, error } = await client.rpc("case_followup_decide", { p_request_id: input.id, p_outcome: input.outcome, p_reason: input.reason, p_expected_total: input.expected_total, p_public_message: input.public_message });
  if (error || result !== "ok") redirect(`${path}?erro=${encodeURIComponent(error ? "salvar" : String(result))}`);
  revalidatePath(path);
  revalidatePath("/operador/atendimentos");
  revalidatePath("/cliente/atendimento");
  redirect(`${path}?salvo=1`);
}

export async function recordCaseFollowup(data: FormData) {
  const { client } = await requireOperator();
  const input = followupInput(Object.fromEntries(data));
  if (!input) redirect("/operador/pos-venda?erro=invalid");
  const { data: result, error } = await client.rpc("case_followup_record", { p_event_id: input.id, p_request_key: input.request_key, p_status: input.status, p_notes: input.notes, p_public_message: input.public_message });
  if (error || result !== "ok") redirect("/operador/pos-venda?erro=salvar");
  revalidatePath("/operador/pos-venda");
  revalidatePath("/cliente/pos-venda");
  const page = Number(data.get("pagina"));
  redirect(`/operador/pos-venda?estado=all&salvo=1&pagina=${Number.isSafeInteger(page) && page > 0 && page <= 1000000 ? page : 1}&evento=${input.id}#caso-${input.id}`);
}
