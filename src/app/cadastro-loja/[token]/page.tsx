import type { Metadata } from "next";
import Image from "next/image";
import { connection } from "next/server";
import { StoreRegistrationForm } from "@/components/store-registration-form";
import { getPublicSupabaseConfig, serverFetch } from "@/lib/supabase/env";
import { registrationValues, type RegistrationValues, type StoreRegistrationRow } from "@/lib/store/registration";

export const metadata: Metadata = { title: "Cadastro da loja · CredMaisPay", robots: { index: false, follow: false } };

type InviteStatus = { valid: boolean; used: boolean; label?: string | null; segment?: string; segmentOther?: string | null; sharedPayout?: boolean; correction?: boolean; reason?: string | null; prefill?: Record<string, unknown> };

/** Previous submission, in form values, for a correction link: the owner fixes only what was asked. */
function prefillValues(prefill: Record<string, unknown> | undefined): RegistrationValues {
  if (!prefill || typeof prefill !== "object") return {};
  const row = Object.fromEntries(Object.entries(prefill).map(([key, value]) => [key, value == null || value === "" ? null : String(value)])) as unknown as StoreRegistrationRow;
  return { ...registrationValues({ ...row, slug: "" }), payout_pix_key: String(prefill.payout_pix_key ?? ""), payout_pix_key_type: String(prefill.payout_pix_key_type ?? "") };
}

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
          : <>
            {status.correction && <section className="detail-card signup-correction-note" role="status"><h2>Ajuste pedido pela CredMaisPay</h2><p>{status.reason}</p><p className="form-microcopy">O formulário já traz os dados da loja e do endereço. Por segurança, digite de novo CPF e e-mails{status.sharedPayout ? "" : " e chave Pix"}{status.prefill?.person_type !== "pf" ? " e anexe o cartão CNPJ outra vez" : ""}. Depois envie.</p></section>}
            <StoreRegistrationForm mode="signup" token={token} initial={status.correction ? prefillValues(status.prefill) : undefined}
              signupSegment={status.segment ?? "otica"} signupSegmentOther={status.segmentOther ?? ""} sharedPayout={status.sharedPayout === true} />
          </>}
    </div>
  </main>;
}
