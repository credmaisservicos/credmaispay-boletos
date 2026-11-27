"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { stepUpHref } from "@/lib/auth/step-up-target";
import { isPreviewMode } from "@/lib/preview/client";
import { API_KEY_SCOPE_IDS, STORE_INTEGRATIONS_PATH, type ApiKeyIssueState } from "@/lib/store/api-keys";
import { requireStore } from "@/lib/store/context";

const issueSchema = z.object({
  requestId: z.uuid(),
  name: z.string().trim().min(1).max(80),
  environment: z.enum(["test", "live"]),
  scopes: z.array(z.enum(API_KEY_SCOPE_IDS)).min(1).max(API_KEY_SCOPE_IDS.length),
});

export async function issueStoreApiKey(_previous: ApiKeyIssueState, form: FormData): Promise<ApiKeyIssueState> {
  const [demo, context] = await Promise.all([isPreviewMode(), requireStore(true)]);
  if (demo || context.membership.role !== "store_admin") return { error: "A administração da unidade pode criar chaves de API." };
  if (form.get("unidade") !== context.storeId) return { error: "A unidade ativa mudou. Atualize a página para continuar." };
  if (context.blocked || context.billingCheckError) return { error: "A criação de chaves exige uma unidade liberada." };
  const parsed = issueSchema.safeParse({
    requestId: form.get("pedido"), name: form.get("nome"), environment: form.get("ambiente"), scopes: form.getAll("escopo"),
  });
  if (!parsed.success) return { error: "Informe o nome, o ambiente e pelo menos uma permissão." };
  await requireFreshMfa(context.client, STORE_INTEGRATIONS_PATH);

  const { data, error } = await context.client.rpc("create_store_api_key", {
    p_store_id: context.storeId, p_request_id: parsed.data.requestId, p_name: parsed.data.name,
    p_environment: parsed.data.environment, p_scopes: parsed.data.scopes,
  });
  if (error?.code === "28000") redirect(stepUpHref(STORE_INTEGRATIONS_PATH));
  if (error) return { error: "Não foi possível criar a chave. Tente novamente." };
  revalidatePath(STORE_INTEGRATIONS_PATH);
  return typeof data === "string" ? { credential: data }
    : { error: "A chave desta solicitação já foi criada. Se precisar de outro valor, revogue a chave na lista e crie outra." };
}

export async function revokeStoreApiKey(form: FormData) {
  const [demo, context] = await Promise.all([isPreviewMode(), requireStore(true)]);
  if (demo || context.membership.role !== "store_admin") redirect("/loja?permissao=1");
  if (form.get("unidade") !== context.storeId) redirect(`${STORE_INTEGRATIONS_PATH}?erro=unidade`);
  const id = z.uuid().safeParse(form.get("chave"));
  if (!id.success || form.get("confirmar") !== "on") redirect(`${STORE_INTEGRATIONS_PATH}?erro=confirmar`);
  await requireFreshMfa(context.client, STORE_INTEGRATIONS_PATH);

  const { data, error } = await context.client.rpc("revoke_store_api_key", { p_store_id: context.storeId, p_key_id: id.data });
  if (error?.code === "28000") redirect(stepUpHref(STORE_INTEGRATIONS_PATH));
  if (error || data !== true) redirect(`${STORE_INTEGRATIONS_PATH}?erro=revogar`);
  revalidatePath(STORE_INTEGRATIONS_PATH);
  redirect(`${STORE_INTEGRATIONS_PATH}?chave=revogada`);
}
