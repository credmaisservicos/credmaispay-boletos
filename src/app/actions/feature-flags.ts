"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { requireOperatorPermission } from "@/lib/operator/context";

const path = "/operador/configuracoes/funcoes-em-teste";
const key = z.string().regex(/^[a-z][a-z0-9_]{2,63}$/);
const input = z.object({ state: z.enum(["off", "pilot", "on"]), revision: z.string().regex(/^\d{1,10}$/).transform(Number).pipe(z.number().int().min(0).max(2147483647)) });

export async function saveFeatureFlag(form: FormData) {
  const { client } = await requireOperatorPermission("admin");
  const flag = key.safeParse(form.get("key"));
  const parsed = input.safeParse({ state: form.get("state"), revision: form.get("revision") });
  if (!flag.success || !parsed.success) redirect(`${path}?erro=dados`);
  const back = `${path}?funcao=${flag.data}`;
  const stores = z.array(z.uuid()).safeParse(parsed.data.state === "pilot" ? form.getAll("store") : []);
  if (!stores.success || (parsed.data.state === "pilot" && stores.data.length === 0)) redirect(`${back}&erro=unidades`);
  await requireFreshMfa(client, back);
  const { data, error } = await client.rpc("operator_set_feature_flag", {
    p_key: flag.data, p_state: parsed.data.state, p_store_ids: stores.data, p_expected_revision: parsed.data.revision,
  });
  if (error?.code === "P4092") redirect(`${back}&erro=alterada`);
  if (error?.code === "22023") redirect(`${back}&erro=unidades`);
  if (error || data !== true) redirect(`${back}&erro=indisponivel`);
  revalidatePath(path);
  redirect(`${back}&salvo=1`);
}
