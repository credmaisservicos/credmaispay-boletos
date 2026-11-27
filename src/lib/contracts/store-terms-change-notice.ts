import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { sendCustomerMessageDelivery } from "@/lib/messages/delivery";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { renderStoreTerms } from "./store-terms";

const contextSchema = z.object({
  template: z.string(), version: z.string(), effective_on: z.iso.date(), notice_days: z.number().int().positive(),
  before_version: z.string(), before_annex: z.string(), after_annex: z.string(), company: z.string(),
  store_name: z.string(), store_legal_name: z.string(), representative_name: z.string(),
});
const base = z.object({ offer_id: z.uuid(), context: contextSchema });
const deliverySchema = z.discriminatedUnion("channel", [
  base.extend({ channel: z.literal("email"), recipient: z.email() }),
  base.extend({ channel: z.literal("whatsapp"), recipient: z.string().regex(/^\d{10,11}$/) }),
]);

function annexConditions(annex: string) {
  const conditions = new Map<string, string>();
  for (const line of annex.split(/\r?\n/)) {
    const fields = /^\|\s*([^|]+?)\s*\|\s*(.*?)\s*\|$/.exec(line);
    if (fields && fields[1] !== "Condição" && !/^[-:]+$/.test(fields[1])) conditions.set(fields[1], fields[2]);
  }
  return conditions;
}

function noticeMessage(context: z.infer<typeof contextSchema>, url: string) {
  const before = annexConditions(context.before_annex);
  const after = annexConditions(context.after_annex);
  const changes = [...new Set([...before.keys(), ...after.keys()])].filter(key => before.get(key) !== after.get(key));
  const summary = (version: string, conditions: Map<string, string>) => [
    `Versão ${version}`, ...changes.flatMap(key => conditions.has(key) ? [`${key}: ${conditions.get(key)}`] : []),
  ].join(" · ");
  const { body } = renderStoreTerms(context.template, {
    "documento.versao": context.version, "documento.vigencia": context.effective_on.split("-").reverse().join("/"),
    "anexo1.prazo_aviso_mudanca": `${context.notice_days} dias`,
    "aceite.painel_url": url, "empresa.razao_social": context.company, "loja.razao_social": context.store_legal_name,
    "unidade.nome": context.store_name, "responsavel.nome": context.representative_name,
    "alteracao.antes": summary(context.before_version, before), "alteracao.depois": summary(context.version, after),
    "alteracao.resumo": "Confira a comparação do contrato e dos anexos no painel.",
  });
  const email = body.match(/^## E-mail\s*\n([\s\S]*?)^## WhatsApp\s*$/m)?.[1].trim();
  const whatsapp = body.match(/^## WhatsApp\s*\n([\s\S]*?)^## Faixa do painel\s*$/m)?.[1].trim();
  const subject = email?.match(/^\*\*Assunto\*\* · (.+)$/m)?.[1];
  if (!email || !whatsapp || !subject) throw new Error("Aviso de alteração incompleto.");
  return {
    subject,
    email: email.replace(/^\*\*Assunto\*\* · .+\r?\n+/, "")
      .replace(/^\| Antes \| Depois \|\r?\n\| --- \| --- \|\r?\n\| (.*?) \| (.*?) \|$/m, "Antes — $1\nDepois — $2")
      .replace(/\[[^\]]+\]\(https:\/\/[^)]+\)/g, url),
    whatsapp,
  };
}

export async function deliverStoreTermsChangeNotice(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>) {
  let result: "empty" | "accepted" | "failed" | "unknown" = "empty";
  for (let index = 0; index < 4; index++) {
    const claim = randomUUID();
    const { data, error } = await admin.rpc("claim_store_terms_change_notice", { p_claim: claim });
    if (error) return "failed";
    if (data === null) return result;
    const parsed = deliverySchema.safeParse(data);
    if (!parsed.success) return "failed";
    const job = parsed.data;
    const idempotencyKey = `store-terms-notice/${job.offer_id}/${job.channel}`;
    let outcome: "accepted" | "failed" | "unknown" = "failed";
    const origin = URL.parse(process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL ?? "");
    if (origin?.protocol === "https:") {
      let message;
      try {
        message = noticeMessage(job.context, new URL("/loja/contratos#alteracao-contratual", origin).href);
      } catch { /* The message could not be built before any provider request. */ }
      if (message) {
        const delivery = await sendCustomerMessageDelivery({
          ...(job.channel === "email" ? { email: job.recipient } : { phone: job.recipient }),
          emailSubject: message.subject, emailText: message.email, emailButton: "Conferir no painel",
          whatsappText: message.whatsapp, idempotencyKey,
        }).catch(() => null);
        const status = delivery ? delivery[job.channel] : "unknown";
        outcome = status === "skipped" ? "failed" : status;
      }
    }
    const { data: recorded, error: finishError } = await admin.rpc("finish_store_terms_change_notice", {
      p_offer: job.offer_id, p_channel: job.channel, p_claim: claim, p_outcome: outcome,
    });
    if (finishError || !recorded) return "failed";
    if (outcome === "unknown" || (outcome === "failed" && result !== "unknown") || result === "empty") result = outcome;
  }
  return result;
}
