import type { Metadata } from "next";
import { CredComprasIdentity } from "@/components/credcompras-identity";
import { connection } from "next/server";
import { StoreRegistrationForm } from "@/components/store-registration-form";
import { readPublicRpc } from "@/lib/supabase/public-rpc-view";
import { ErrorNote } from "@/components/ui";
import { registrationValues, type RegistrationValues, type StoreRegistrationRow } from "@/lib/store/registration";

export const metadata: Metadata = { title: "Cadastro da loja · CredCompras", robots: { index: false, follow: false } };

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
  const lookup = !sent && /^[A-Za-z0-9_-]{32}$/.test(token) ? await readPublicRpc<InviteStatus>("store_signup_invite_status", { p_token: token }) : null;
  const status = (lookup?.status === "ok" ? lookup.data : null) ?? { valid: false, used: false };

  return <main className="signup-page">
    <header className="signup-top"><CredComprasIdentity size="md" /></header>
    <div className="page-content signup-content">
      <div className="page-heading"><div><h1>{status.correction ? "Corrigir cadastro da loja" : "Cadastro da loja"}</h1>
        {status.valid && !status.correction && <p>Preencha os dados da loja e do responsável. Para empresas, anexe o cartão CNPJ.</p>}</div></div>
      {sent
        ? <section className="detail-card" role="status"><h2>Cadastro enviado</h2><p>Confira o e-mail do responsável para acompanhar a análise. Quando a loja for aprovada, ele recebe o convite para criar a senha.</p></section>
        : lookup?.status === "unavailable"
          ? <ErrorNote retry>Não foi possível consultar o cadastro. Tente usar este mesmo link novamente.</ErrorNote>
        : !status.valid
          ? <section className="detail-card"><h2>Link indisponível</h2><p>{status.used ? "Este link já foi usado para enviar um cadastro." : "Este link expirou, foi cancelado ou não existe."} Peça um novo link à CredCompras.</p></section>
          : <>
            {status.correction && <section className="detail-card signup-correction-note" role="status"><h2>Ajuste pedido pela CredCompras</h2><p>{status.reason}</p><p>Revise os dados preenchidos da loja e do endereço. Para preservar a segurança do cadastro, informe novamente:</p><ul><li>CPF e e-mails do cadastro.</li>{!status.sharedPayout && <li>Chave Pix, se for usar no cadastro.</li>}{status.prefill?.person_type !== "pf" && <li>Cartão CNPJ.</li>}</ul></section>}
            <StoreRegistrationForm mode="signup" token={token} initial={status.correction ? prefillValues(status.prefill) : undefined}
              signupSegment={status.segment ?? "otica"} signupSegmentOther={status.segmentOther ?? ""} sharedPayout={status.sharedPayout === true} />
          </>}
    </div>
  </main>;
}
