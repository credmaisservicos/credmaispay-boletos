"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { getBankConfig } from "@/lib/bank/asaas-api";
import { operatorCan } from "@/lib/operator/permissions";
import { isPreviewMode } from "@/lib/preview/client";

const path = "/operador/repasses";
const selections = z.array(z.tuple([z.uuid(), z.uuid()])).min(1).max(6);

/** Confirms only the original first approvals chosen after reviewing the payout details. */
export async function approveStoreAdvanceBatch(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator"
    || !operatorCan(context.membership.operator_role, "finance")) redirect("/acesso-negado");
  const pageValue = formData.get("aprovar");
  const page = typeof pageValue === "string" && /^[1-9][0-9]{0,6}$/.test(pageValue) ? Math.min(1_000_000, Number(pageValue)) : 1;
  const back = (feedback: Record<string, string> = {}) => {
    const search = new URLSearchParams({ ...(page > 1 ? { aprovar: String(page) } : {}), ...feedback });
    return `${path}${search.size ? `?${search}` : ""}#a-aprovar`;
  };
  if (await isPreviewMode() || getBankConfig()?.environment === "sandbox") redirect(back({ erro: "aval-lote-ambiente" }));
  const parsed = selections.safeParse(formData.getAll("aval").map((item) => typeof item === "string" ? item.toLowerCase().split(":") : []));
  if (!parsed.success || formData.get("conferido") !== "yes"
    || new Set(parsed.data.map(([payout]) => payout)).size !== parsed.data.length
    || new Set(parsed.data.map(([, approval]) => approval)).size !== parsed.data.length) redirect(back({ erro: "aval-lote-selecao" }));

  const items = parsed.data.map(([payout_id, approval_id]) => ({ payout_id, approval_id }));
  await requireFreshMfa(context.client, back());
  const { data, error } = await context.client.rpc("approve_store_advance_batch", { p_items: items });
  if (error?.code === "28000") redirect(back({ erro: "aval-lote-mfa" }));
  if (error?.code === "P0J18") redirect(back({ erro: "aval-lote-alterado" }));
  if (error || data !== items.length) redirect(back({ erro: "aval-lote-falha" }));
  revalidatePath(path);
  redirect(back({ avales: String(data) }));
}
