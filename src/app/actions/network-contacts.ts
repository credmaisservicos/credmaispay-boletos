"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";

const contact = z.object({
  store: z.uuid(),
  phone: z.string().trim().max(30),
  email: z.union([z.email().max(254), z.literal("")]),
  whatsapp: z.string().transform((value) => value.replace(/\D/g, "")).refine((value) => value === "" || /^[1-9][0-9]9?[0-9]{8}$/.test(value)),
});

/** Head office administration: contacts of one branch. The database confirms the network reach and audits the change. */
export async function saveNetworkUnitContacts(form: FormData) {
  const { client } = await requireRole(["store_admin"]);
  const field = (name: string) => { const value = form.get(name); return typeof value === "string" ? value : ""; };
  const parsed = contact.safeParse({ store: field("store_id"), phone: field("phone"), email: field("email").trim().toLowerCase(), whatsapp: field("whatsapp") });
  if (!parsed.success) redirect(`/unidades/dados?erro=campos&unidade=${encodeURIComponent(field("store_id").slice(0, 36))}#u-${field("store_id").slice(0, 36)}`);
  const { error } = await client.rpc("update_network_unit_contacts", {
    p_store_id: parsed.data.store, p_phone: parsed.data.phone, p_email: parsed.data.email, p_whatsapp: parsed.data.whatsapp,
  });
  if (error) redirect(`/unidades/dados?erro=${error.code === "42501" ? "acesso" : "salvar"}&unidade=${parsed.data.store}#u-${parsed.data.store}`);
  revalidatePath("/unidades/dados");
  redirect(`/unidades/dados?salvo=${parsed.data.store}#u-${parsed.data.store}`);
}
