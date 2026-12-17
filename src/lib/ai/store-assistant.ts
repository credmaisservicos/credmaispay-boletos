import "server-only";
import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import { fetchProvider } from "@/lib/provider-observability";
import type { TutorialGuide } from "@/lib/store/tutorial";
import type { StoreDestination } from "@/lib/store/navigation";
import { redactPersonalData } from "./redact.mjs";
import { openAiReasoning } from "./reasoning";

export type AssistantMessage = { role: "user" | "assistant"; content: string };

const MODEL = (process.env.STORE_ASSISTANT_MODEL || process.env.SUPPORT_AI_MODEL || process.env.AI_REVIEW_MODEL || "").trim();
const isOpenAi = MODEL.startsWith("gpt-") || /^o\d/.test(MODEL);

export const storeAssistantConfigured = () => /^(claude|gpt|o\d)[a-z0-9.-]{1,40}$/.test(MODEL)
  && Boolean(isOpenAi ? process.env.OPENAI_API_KEY : process.env.ANTHROPIC_API_KEY);

const RULES = `Você é o assistente do painel da loja CredCompras (crediário com boleto e Pix). Responda em português do Brasil, curto e prático, em passos numerados quando for um procedimento. Escreva em texto simples, sem markdown (sem asteriscos, # ou tabelas).
Use somente o CONHECIMENTO abaixo (guias do painel e telas disponíveis para esta pessoa). Quando indicar uma tela, escreva o endereço exato que começa com /loja (ex.: /loja/solicitacoes/nova) para virar link.
Se a resposta não estiver no conhecimento, diga que não sabe e indique /loja/suporte para falar com a CredCompras. Não invente botões, telas, prazos, taxas ou regras.
Você não vê dados de clientes, vendas ou valores desta loja; para isso, indique a tela onde a pessoa confere.
A decisão de crédito é sempre da equipe CredCompras: nunca prometa aprovação, limite, prazo de análise ou resultado de consulta. Não peça nem repita CPF, documentos ou dados pessoais.`;

/** Knowledge sent with each question: the guides and screens this person can open (nothing about customers or sales). */
export function storeAssistantKnowledge(guides: TutorialGuide[], screens: StoreDestination[]) {
  const guideText = guides.map((guide) => [
    `## ${guide.title} (/loja/tutorial/${guide.slug})`, guide.summary,
    ...guide.steps.map((step, index) => `${index + 1}. ${step}`),
    ...guide.notes.map((note) => `Obs.: ${note}`),
    ...guide.links.map((link) => `Tela: ${link.label} (${link.href})`),
  ].join("\n")).join("\n\n");
  const screenText = screens.map((screen) => `- ${screen.label} (${screen.href}): ${screen.description}`).join("\n");
  return `# Telas disponíveis\n${screenText}\n\n# Guias do painel\n${guideText}`;
}

/** Sends the conversation (personal data removed) and returns the answer text, or null when the provider fails. */
export async function askStoreAssistant(history: AssistantMessage[], knowledge: string) {
  const messages = history.map((message) => ({ role: message.role, content: redactPersonalData(message.content) }));
  const instructions = `${RULES}\n\n# CONHECIMENTO\n${knowledge}`;
  try {
    if (isOpenAi) {
      const client = new OpenAI({ timeout: 30_000, maxRetries: 0, fetch: fetchProvider.bind(null, "openai") });
      const response = await client.responses.create({ model: MODEL, store: false, ...openAiReasoning(MODEL, "low"), instructions, input: messages, max_output_tokens: 3000 });
      return response.status === "incomplete" ? null : response.output_text.trim() || null;
    }
    const client = new Anthropic({ timeout: 30_000, maxRetries: 0, fetch: fetchProvider.bind(null, "anthropic") });
    const response = await client.messages.create({ model: MODEL, max_tokens: 1200, system: instructions, messages });
    return response.content.flatMap((block) => block.type === "text" ? [block.text] : []).join("").trim() || null;
  } catch {
    return null;
  }
}
