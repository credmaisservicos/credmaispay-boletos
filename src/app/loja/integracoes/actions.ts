"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { stepUpHref } from "@/lib/auth/step-up-target";
import { isPreviewMode } from "@/lib/preview/client";
import { API_KEY_SCOPE_IDS, STORE_INTEGRATIONS_PATH, type ApiKeyIssueState } from "@/lib/store/api-keys";
import { requireStore } from "@/lib/store/context";
import { createStoreWebhookSecret, storeWebhookKey } from "@/lib/store/webhook-key";
import { normalizeStoreWebhookUrl, validateStoreWebhookDestination } from "@/lib/store/webhook-transport";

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
  // Only keys for the environment this server answers can ever authenticate.
  if (parsed.data.environment !== process.env.STORE_API_ENVIRONMENT) return { error: "A API não atende chaves deste ambiente neste endereço." };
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

type WebhookInstallState = { error?: string; secret?: string };

async function webhookAdmin(form: FormData) {
  const [demo, context] = await Promise.all([isPreviewMode(), requireStore(true)]);
  if (demo || context.membership.role !== "store_admin") return { error: "permissao" } as const;
  if (form.get("unidade") !== context.storeId) return { error: "unidade" } as const;
  const environment = process.env.STORE_API_ENVIRONMENT;
  const key = environment === "test" || environment === "live" ? storeWebhookKey() : null;
  if (!key) return { error: "indisponivel" } as const;
  return { context, key };
}

export async function installStoreWebhook(_previous: WebhookInstallState, form: FormData): Promise<WebhookInstallState> {
  const access = await webhookAdmin(form);
  if (access.error) {
    if (access.error === "unidade") return { error: "A unidade ativa mudou. Atualize a página para continuar." };
    if (access.error === "permissao") return { error: "A administração da unidade pode configurar webhooks." };
    return { error: "Webhooks estão indisponíveis neste ambiente." };
  }
  const { context, key } = access;
  if (context.blocked || context.billingCheckError) return { error: "A configuração de webhooks exige uma unidade liberada." };
  const requestId = z.uuid().safeParse(form.get("pedido"));
  const value = form.get("url");
  const url = typeof value === "string" ? normalizeStoreWebhookUrl(value) : null;
  if (!url) return { error: "Informe uma URL pública HTTPS na porta 443." };
  if (!requestId.success || form.get("confirmar") !== "on") return { error: "Confira a URL e confirme o destino." };
  await requireFreshMfa(context.client, STORE_INTEGRATIONS_PATH);
  if (!await validateStoreWebhookDestination(url)) return { error: "Não foi possível validar o destino público. Confira a URL e tente novamente." };

  const { secret, box } = createStoreWebhookSecret(key, context.storeId, requestId.data);
  const { data, error } = await context.client.rpc("install_store_webhook", {
    p_store_id: context.storeId, p_request_id: requestId.data, p_url: url, p_secret_box: box, p_confirmed: true,
  });
  if (error?.code === "28000") redirect(stepUpHref(STORE_INTEGRATIONS_PATH));
  if (error) return { error: "Não foi possível configurar o webhook. Tente novamente." };
  if (data !== true) return { error: "A configuração desta solicitação já foi concluída. Crie outra configuração para gerar um novo segredo." };
  revalidatePath(STORE_INTEGRATIONS_PATH);
  return { secret };
}

function webhookFailure(reason: string): never {
  redirect(`${STORE_INTEGRATIONS_PATH}?webhook_erro=${reason}#webhooks`);
}

async function changeStoreWebhook(form: FormData, operation: "disable" | "retry") {
  const access = await webhookAdmin(form);
  if (access.error) {
    if (access.error === "permissao") redirect("/loja?permissao=1");
    webhookFailure(access.error);
  }
  const { context } = access;
  const id = z.uuid().safeParse(form.get("registro"));
  if (!id.success || (operation === "disable" && form.get("confirmar") !== "on")) {
    webhookFailure("confirmar");
  }
  if (operation === "retry" && (context.blocked || context.billingCheckError)) webhookFailure("unidade_bloqueada");
  await requireFreshMfa(context.client, STORE_INTEGRATIONS_PATH);

  const { data, error } = operation === "disable"
    ? await context.client.rpc("disable_store_webhook", { p_store_id: context.storeId, p_endpoint_id: id.data })
    : await context.client.rpc("retry_store_webhook", { p_store_id: context.storeId, p_delivery_id: id.data });
  if (error?.code === "28000") redirect(stepUpHref(STORE_INTEGRATIONS_PATH));
  if (error || data !== true) webhookFailure(operation === "disable" ? "desativar" : "reenviar");
  revalidatePath(STORE_INTEGRATIONS_PATH);
  redirect(`${STORE_INTEGRATIONS_PATH}?webhook=${operation === "disable" ? "desativado" : "reenfileirado"}#webhooks`);
}

export async function disableStoreWebhook(form: FormData) {
  await changeStoreWebhook(form, "disable");
}

export async function retryStoreWebhook(form: FormData) {
  await changeStoreWebhook(form, "retry");
}
