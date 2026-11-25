import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { getPublicSupabaseConfig, serverFetch } from "@/lib/supabase/env";

export type LegalInfo = { legal_name: string | null; cnpj: string | null; phone: string | null; email: string | null };

/** Company data printed on the carnet (public RPC, no login). */
export async function loadLegalInfo(): Promise<LegalInfo> {
  const empty = { legal_name: null, cnpj: null, phone: null, email: null };
  const config = getPublicSupabaseConfig();
  if (!config) return empty;
  try {
    const response = await serverFetch(`${config.url}/rest/v1/rpc/public_legal_info`, {
      method: "POST", cache: "no-store",
      headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}`, "Content-Type": "application/json" },
      body: "{}",
    });
    return response.ok ? { ...empty, ...(await response.json() as LegalInfo | null ?? {}) } : empty;
  } catch {
    return empty;
  }
}

export const companyLine = (info: LegalInfo) => [
  info.legal_name ?? "CredMaisPay",
  info.cnpj ? `CNPJ ${info.cnpj.replace(/^([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})([0-9]{2})$/, "$1.$2.$3/$4-$5")}` : null,
].filter(Boolean).join(", ");

export const contactLine = (info: LegalInfo) => [info.phone, info.email].filter(Boolean).join(" · ") || "pelo suporte no sistema";

/** Simple public page for legal texts (terms and privacy). */
export function LegalPage({ title, updated, current, children }: { title: string; updated: string; current: "/termos" | "/privacidade" | "/excluir-conta"; children: ReactNode }) {
  return <main className="portal-page">
    <article className="portal-card legal-text">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={150} height={50} className="portal-logo" />
      <h1>{title}</h1>
      <p className="form-microcopy">Última atualização: {updated}</p>
      {children}
      <nav className="inline-actions form-microcopy mt-4" aria-label="Documentos legais relacionados">
        {current !== "/termos" && <Link href="/termos">Termos de uso</Link>}
        {current !== "/privacidade" && <Link href="/privacidade">Política de privacidade</Link>}
        {current !== "/excluir-conta" && <Link href="/excluir-conta">Como excluir a conta</Link>}
      </nav>
    </article>
  </main>;
}
