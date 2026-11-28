import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { VerifyForm } from "./verify-form";
import { AuthCard } from "../auth-card";
import { stepUpReturnPath } from "@/lib/auth/step-up-target";
import { payoutNoticeLoginHref, payoutNoticeLoginStepHref, payoutNoticeUnit } from "@/lib/auth/payout-notice-target";

import "./verify.css";

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ confirmar?: string | string[]; voltar?: string | string[]; unidade_aviso?: string | string[]; senha?: string }> }) {
  const [params, client] = await Promise.all([searchParams, createSupabaseServerClient()]);
  const passwordSetup = params.senha === "1";
  const unitNoticeId = !passwordSetup && params.confirmar === undefined ? payoutNoticeUnit(params.unidade_aviso) : null;
  const { data } = client ? await client.auth.getUser() : { data: { user: null } };
  if (!data.user) redirect(payoutNoticeLoginHref(unitNoticeId));
  const verified = (data.user.factors ?? []).filter((factor) => factor.status === "verified");
  const totpId = verified.find((factor) => factor.factor_type === "totp")?.id ?? null;
  const phoneId = verified.find((factor) => factor.factor_type === "phone")?.id ?? null;
  const emailHint = maskEmail(data.user.email);
  const returnTo = passwordSetup ? "/definir-senha" : params.confirmar === "1" ? stepUpReturnPath(params.voltar) : null;
  if (!totpId && !phoneId && passwordSetup) redirect(verified.length ? "/entrar?erro=configuracao" : "/definir-senha");
  if (!totpId && !phoneId) redirect(returnTo?.startsWith("/loja/") ? "/loja/conta#codigo-mensagem" : payoutNoticeLoginStepHref("/inicio", unitNoticeId));
  return <AuthCard title={returnTo ? "Confirme sua identidade" : "Verificação em duas etapas"} description={returnTo ? "Confirme o código de segurança para continuar." : "Confirme o código de segurança para entrar."}>
    <VerifyForm totpId={totpId} phoneId={phoneId} emailHint={emailHint} returnTo={returnTo} unitNoticeId={unitNoticeId} />
  </AuthCard>;
}

function maskEmail(email?: string) {
  const domain = email?.split("@").at(-1);
  return domain ? `••••@${domain}` : null;
}
