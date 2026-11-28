import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { VerifyForm } from "./verify-form";
import { AuthCard } from "../auth-card";
import { stepUpReturnPath } from "@/lib/auth/step-up-target";
import { payoutNoticeLoginHref, payoutNoticeLoginStepHref, payoutNoticeUnit } from "@/lib/auth/payout-notice-target";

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
  const phoneHint = maskPhone(data.user.phone);
  const returnTo = passwordSetup ? "/definir-senha" : params.confirmar === "1" ? stepUpReturnPath(params.voltar) : null;
  if (!totpId && !phoneId && passwordSetup) redirect(verified.length ? "/entrar?erro=configuracao" : "/definir-senha");
  if (!totpId && !phoneId) redirect(returnTo?.startsWith("/loja/") ? "/loja/conta#codigo-mensagem" : payoutNoticeLoginStepHref("/inicio", unitNoticeId));
  return <AuthCard title={returnTo ? "Confirme sua identidade" : "Verificação em duas etapas"} description={totpId && phoneId ? "Use seu aplicativo autenticador ou escolha uma forma de receber o código." : phoneId ? "Escolha uma forma de receber o código de acesso." : "Abra o aplicativo autenticador e informe o código de 6 dígitos."}>
    <VerifyForm totpId={totpId} phoneId={phoneId} emailHint={emailHint} phoneHint={phoneHint} returnTo={returnTo} unitNoticeId={unitNoticeId} />
  </AuthCard>;
}

function maskEmail(email?: string) {
  const domain = email?.split("@").at(-1);
  return domain ? `••••@${domain}` : null;
}

function maskPhone(phone?: string) {
  const digits = phone?.replace(/\D/g, "") ?? "";
  return digits.length >= 4 ? `•••• ${digits.slice(-4)}` : null;
}
