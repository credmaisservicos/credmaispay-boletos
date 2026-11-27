"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { isPreviewMode } from "@/lib/preview/client";

const target = "/loja/contratos";

export async function requestStoreTermsClosure(form: FormData) {
  const { client } = await requireRole(["store_admin"]);
  const acceptance = z.uuid().safeParse(form.get("acceptance_id"));
  if (!acceptance.success || form.get("confirm") !== "on" || await isPreviewMode()) {
    redirect(`${target}?encerramento=erro#encerramento`);
  }
  const { data, error } = await client.rpc("request_store_terms_closure", { p_acceptance_id: acceptance.data });
  redirect(`${target}?encerramento=${!error && data === true ? "pedido" : "erro"}#encerramento`);
}
