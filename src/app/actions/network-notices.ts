"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStore } from "@/lib/store/context";

const notice = z.object({ title: z.string().trim().min(3).max(120), body: z.string().trim().min(3).max(4000), units: z.array(z.uuid()).min(1).max(200) });

/** The network administration sends a notice to the chosen units; the database checks each unit belongs to the network. */
export async function sendNetworkNotice(form: FormData) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
  if (await isPreviewMode()) redirect("/unidades/recados?erro=previa");
  const parsed = notice.safeParse({ title: form.get("titulo"), body: form.get("texto"), units: form.getAll("unidade") });
  if (!parsed.success) redirect("/unidades/recados?erro=dados");
  const { error } = await client.rpc("create_network_notice", { p_title: parsed.data.title, p_body: parsed.data.body, p_store_ids: [...new Set(parsed.data.units)] });
  revalidatePath("/unidades/recados");
  redirect(error ? `/unidades/recados?erro=${error.code === "42501" ? "acesso" : "enviar"}` : "/unidades/recados?enviado=1");
}

export async function archiveNetworkNotice(form: FormData) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) redirect("/unidades/recados?erro=dados");
  const { error } = await client.rpc("archive_network_notice", { p_id: id.data });
  revalidatePath("/unidades/recados");
  redirect(error ? "/unidades/recados?erro=arquivar" : "/unidades/recados?arquivado=1");
}

/** A person of the unit confirms reading a notice of the matrix (unit of the request, checked by the database). */
export async function markNetworkNoticeRead(form: FormData) {
  const { client } = await requireStore();
  const id = z.uuid().safeParse(form.get("id"));
  const { error } = id.success ? await client.rpc("mark_network_notice_read", { p_id: id.data }) : { error: true };
  revalidatePath("/loja/comunicados");
  redirect(error ? "/loja/comunicados?erro=recado#recados-matriz" : "/loja/comunicados#recados-matriz");
}
