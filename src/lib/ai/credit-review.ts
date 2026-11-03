import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

export const AI_REVIEW_MODEL = "claude-opus-5-5";

const Opinion = z.object({
  recommendation: z.enum(["approve", "reject", "request_info"]),
  summary: z.string().min(1).max(1000),
  points: z.array(z.string().max(300)).max(8),
});
export type AiOpinion = z.infer<typeof Opinion>;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["recommendation", "summary", "points"],
  properties: {
    recommendation: { type: "string", enum: ["approve", "reject", "request_info"] },
    summary: { type: "string", description: "Parecer em português do Brasil, até 3 frases." },
    points: { type: "array", items: { type: "string" }, description: "Até 6 pontos curtos que justificam o parecer." },
  },
};

const SYSTEM = `Você é analista de crédito de um crediário de lojas de varejo no Brasil (carnê com parcelas).
Recebe uma proposta de compra parcelada em JSON: valores em centavos, perfil do cliente sem dados pessoais,
comprometimento de renda, sinais de atenção do sistema e o histórico de pagamento do mesmo CPF em compras anteriores.
Dê um parecer para o analista humano: "approve" (aprovar como proposto), "reject" (recusar) ou "request_info"
(faltam documentos ou dados para decidir). Seja conservador: sem histórico, renda não informada ou parcelas acima de
30% da renda pedem cautela. Sem documento de identidade ("identity"), comprovante de endereço ("address") e algum
comprovante de renda ("bank_statement", "payslip" ou "income") na lista "documents", o parecer é "request_info".
Documento em "document_issues" também pede "request_info" ou "reject", nunca "approve". Considere só os dados recebidos; não presuma nada sobre gênero, raça, religião, origem
ou qualquer característica pessoal. Escreva em português do Brasil, frases curtas, citando os números que pesaram.`;

/** One opinion per application. Returns null when the AI is not configured or the answer could not be used. */
export async function aiCreditOpinion(input: unknown): Promise<AiOpinion | null> {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  const client = new Anthropic({ timeout: 120_000 });
  const response = await client.beta.messages.create({
    model: AI_REVIEW_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: "user", content: JSON.stringify(input) }],
  });
  if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens") return null;
  const text = response.content.flatMap((block) => block.type === "text" ? [block.text] : []).join("");
  try {
    const parsed = Opinion.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
