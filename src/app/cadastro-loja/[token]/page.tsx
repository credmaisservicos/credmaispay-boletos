import type { Metadata } from "next";
import Image from "next/image";
import { connection } from "next/server";
import { StoreRegistrationForm } from "@/components/store-registration-form";
import { getPublicSupabaseConfig, serverFetch } from "@/lib/supabase/env";

export const metadata: Metadata = { title: "Cadastro da loja · CredMaisPay", robots: { index: false, follow: false } };

type InviteStatus = { valid: boolean; used: boolean; label?: string | null };

/** Public page opened from the invite link an operator admin sent: the store fills its registration for approval. */
export default async function StoreSignupPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ enviado?: string }> }) {
  await connection();
  const { token } = await params;
  const sent = (await searchParams).enviado === "1";
  const config = getPublicSupabaseConfig();
  let status: InviteStatus = { valid: false, used: false };
  if (config && /^[A-Za-z0-9_-]{32}$/.test(token)) {
    const response = await serverFetch(`${config.url}/rest/v1/rpc/store_signup_invite_status`, {
      method: "POST", cache: "no-store",
      headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_token: token }),
    });
    if (response.ok) status = await response.json() as InviteStatus;
  }

  return <main className="signup-page">
    <header className="signup-top"><Image src="/brand/credmaispay.png" alt="CredMaisPay" width={150} height={50} priority /></header>
    <div className="page-content signup-content">
      <div className="page-heading"><div><p className="eyebrow">Crediário CredMaisPay</p><h1>Cadastro da loja</h1>
        <p>Preencha os dados da loja e do dono ou representante legal. Para empresas, anexe o cartão CNPJ. A CredMaisPay confere o cadastro e, quando aprovar, o responsável recebe por e-mail o acesso ao painel.</p></div></div>
      {sent
        ? <section className="detail-card"><h2>Cadastro enviado</h2><p>Recebemos os dados da loja. Assim que a CredMaisPay aprovar, o responsável recebe um e-mail para criar a senha e entrar no painel.</p></section>
        : !status.valid
          ? <section className="detail-card"><h2>Link indisponível</h2><p>{status.used ? "Este link já foi usado para enviar um cadastro." : "Este link expirou, foi cancelado ou não existe."} Peça um novo link à CredMaisPay.</p></section>
          : <StoreRegistrationForm mode="signup" token={token} />}
    </div>
  </main>;
}
