import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CONTACT_PREFERENCES_ENTRY } from "@/lib/customer/contact-preferences";
import { formatCnpj, isValidCnpj } from "@/lib/validation/cnpj";

export async function collectionNoticeContact(client: SupabaseClient) {
  let config: { creditor?: string | null; cnpj?: string | null; support_phone?: string | null; support_email?: string | null } | null = null;
  try {
    const { data, error } = await client.rpc("collection_notice_identity");
    if (!error) config = data;
  } catch { /* The authenticated preferences and support in the app remain available. */ }
  const creditor = config?.creditor?.trim();
  const cnpj = creditor && config?.cnpj && isValidCnpj(config.cnpj) ? formatCnpj(config.cnpj) : "";
  const contact = [config?.support_phone, config?.support_email].filter(Boolean).join(" · ") || "Atendimento no app da CredCompras";
  const base = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL;
  let preferences = "No app, abra Segurança e privacidade › Como falamos com você.";
  if (base) try {
    const url = new URL(CONTACT_PREFERENCES_ENTRY, base);
    if (url.protocol === "https:" || url.protocol === "http:") preferences = url.href;
  } catch { /* The in-app path also works without a public hostname. */ }
  const footer = [
    cnpj ? `Credor ${creditor} · CNPJ ${cnpj}` : "",
    `Atendimento (SAC) · ${contact}`,
    `Para escolher os avisos por WhatsApp e e-mail, acesse suas preferências de contato. ${preferences}`,
  ].filter(Boolean).join("\n\n");
  return { credor: cnpj ? creditor ?? "" : "", cnpj, contato: contact, footer };
}
