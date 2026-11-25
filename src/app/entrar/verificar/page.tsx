import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AuthCard } from "../auth-card";
import { VerifyForm } from "./verify-form";

export default async function VerifyPage() {
  const client = await createSupabaseServerClient();
  const { data } = client ? await client.auth.getUser() : { data: { user: null } };
  if (!data.user) redirect("/entrar");
  const verified = (data.user.factors ?? []).filter((factor) => factor.status === "verified");
  const totpId = verified.find((factor) => factor.factor_type === "totp")?.id ?? null;
  const phoneId = verified.find((factor) => factor.factor_type === "phone")?.id ?? null;
  const emailHint = maskEmail(data.user.email);
  const phoneHint = maskPhone(data.user.phone);
  if (!totpId && !phoneId) redirect("/inicio");
  return <AuthCard title="Verifique seu acesso">
    <VerifyForm totpId={totpId} phoneId={phoneId} emailHint={emailHint} phoneHint={phoneHint} />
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
