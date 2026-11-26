import "server-only";
import { asaasRequest, getBankConfig } from "./asaas-api";
import { normalizeCnpj } from "@/lib/validation/cnpj";

export async function verifyExternalSignupPixOwner(key: string, type: string, allowedDocuments: readonly string[]) {
  const config = getBankConfig();
  if (!config || !allowedDocuments.length || !["EMAIL", "PHONE", "RANDOM"].includes(type)) return false;

  const query = new URLSearchParams({ type: type === "RANDOM" ? "EVP" : type, key });
  try {
    const result = await asaasRequest(config, `/pix/addressKeys/external?${query}`);
    const document = (result.owner as { cpfCnpj?: unknown } | undefined)?.cpfCnpj;
    if (typeof document !== "string" || /[^A-Za-z0-9./\s-]/.test(document)) return false;
    return allowedDocuments.includes(normalizeCnpj(document));
  } catch {
    return false;
  }
}
