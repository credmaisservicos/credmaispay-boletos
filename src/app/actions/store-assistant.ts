"use server";

import { z } from "zod";
import { askStoreAssistant, storeAssistantConfigured, storeAssistantKnowledge } from "@/lib/ai/store-assistant";
import { requireStore, loadStoreNetworkAdmin } from "@/lib/store/context";
import { storeNavigation } from "@/lib/store/navigation";
import { storeCan } from "@/lib/store/permissions";
import { TUTORIAL_GUIDES } from "@/lib/store/tutorial";

const conversation = z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(1500) })).min(1).max(12)
  .refine((messages) => messages.at(-1)?.role === "user" && messages.at(-1)!.content.length >= 3);

export type StoreAssistantReply = { text: string } | { error: string };

/** Store staff question to the AI assistant: re-checks the session, the permission and the daily quota on every call. */
export async function askStoreAssistantAction(messages: unknown): Promise<StoreAssistantReply> {
  const { client, membership, blocked, unit } = await requireStore(true);
  if (!storeCan(membership, "suporte_ler")) return { error: "Seu perfil não tem acesso ao assistente. Fale com o responsável da loja." };
  if (!storeAssistantConfigured()) return { error: "O assistente está desligado no momento. Use a Central de ajuda em /loja/ajuda." };
  const parsed = conversation.safeParse(messages);
  if (!parsed.success) return { error: "Escreva a pergunta com pelo menos 3 letras (até 1.500 caracteres)." };

  const { data: allowed, error } = await client.rpc("reserve_support_assistant");
  if (error) return { error: "Não foi possível consultar o assistente agora. Tente novamente em instantes." };
  if (allowed !== true) return { error: "Você chegou ao limite de perguntas de hoje. A Central de ajuda (/loja/ajuda) e o suporte (/loja/suporte) continuam disponíveis." };

  const guides = TUTORIAL_GUIDES.filter((guide) => guide.access === "todos"
    || (guide.access === "responsavel" ? membership.role === "store_admin" : storeCan(membership, guide.access)));
  const screens = storeNavigation(membership, { blocked, multiUnit: unit.multi, networkAdmin: Boolean(await loadStoreNetworkAdmin()) })
    .flatMap((group) => group.items.flatMap((item) => item.tabs));
  const text = await askStoreAssistant(parsed.data, storeAssistantKnowledge(guides, screens));
  return text ? { text } : { error: "O assistente não respondeu agora. Tente de novo ou abra a Central de ajuda (/loja/ajuda)." };
}
