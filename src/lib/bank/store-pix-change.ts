import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { sendCustomerMessageDelivery } from "@/lib/messages/delivery";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { verifyExternalSignupPixOwner } from "./store-signup-pix";

type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;
const proof = z.object({ type: z.enum(["EMAIL", "PHONE", "RANDOM"]), key: z.string(), document: z.string(), proof: z.string() });
const notice = z.object({
  channel: z.enum(["email", "whatsapp"]), recipient: z.string(), store_name: z.string(), key_type: z.string(), key_mask: z.string(),
});

export async function verifyStorePixChange(admin: Admin, id: string) {
  const { data, error } = await admin.rpc("read_store_pix_change_verification", { p_id: id });
  const parsed = proof.safeParse(data);
  if (error || !parsed.success) return false;
  const item = parsed.data;
  if (!await verifyExternalSignupPixOwner(item.key, item.type, [item.document])) return false;
  const { data: recorded, error: recordError } = await admin.rpc("confirm_store_pix_change_verification", { p_id: id, p_proof: item.proof });
  return !recordError && recorded === true;
}

export async function deliverStorePixChangeNotices(admin: Admin, id: string) {
  await Promise.allSettled((["email", "whatsapp"] as const).map(async channel => {
    const token = randomUUID();
    const { data, error } = await admin.rpc("claim_store_pix_change_notice", { p_id: id, p_channel: channel, p_claim: token });
    if (error || !data) return;
    const parsed = notice.safeParse(data);
    let outcome: "accepted" | "failed" | "unknown" = "failed";
    if (parsed.success && parsed.data.channel === channel) {
      const item = parsed.data;
      const link = URL.parse(process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL ?? "");
      const href = link?.protocol === "https:" ? new URL("/loja/repasses/conta", link).href : "";
      const message = [
        `Dois operadores aprovaram o pedido de troca da chave Pix de recebimento de ${item.store_name} para ${item.key_type} ${item.key_mask}.`,
        "A conta atual continua ativa. A nova chave só pode ser liberada 24 horas após os avisos por e-mail e WhatsApp.",
        `Se não reconhece o pedido, conteste em Repasses › Conta Pix no painel.${href ? ` ${href}` : ""}`,
      ].join("\n\n");
      const delivery = await sendCustomerMessageDelivery({
        ...(channel === "email" ? { email: item.recipient } : { phone: item.recipient }),
        emailSubject: "Pedido de troca da conta Pix", emailText: message, whatsappText: message,
        idempotencyKey: `store-pix-change/${id}/${channel}`,
      }).catch(() => null);
      const status = delivery?.[channel] ?? "unknown";
      outcome = status === "skipped" ? "failed" : status;
    }
    await admin.rpc("finish_store_pix_change_notice", { p_id: id, p_channel: channel, p_claim: token, p_outcome: outcome });
  }));
}
