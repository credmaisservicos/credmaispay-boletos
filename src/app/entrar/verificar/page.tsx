import Image from "next/image";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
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
  return <main className="auth-page">
    <section className="auth-brand-panel">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} priority />
    </section>
    <section className="auth-main">
      <div className="auth-card">
        <h1>Verificação em duas etapas</h1>
        <p>{totpId && phoneId ? "Use seu aplicativo autenticador ou escolha uma forma de receber o código." : phoneId ? "Escolha uma forma de receber o código de acesso." : "Abra o aplicativo autenticador e informe o código de 6 dígitos."}</p>
        <VerifyForm totpId={totpId} phoneId={phoneId} emailHint={emailHint} phoneHint={phoneHint} />
      </div>
    </section>
  </main>;
}

function maskEmail(email?: string) {
  const domain = email?.split("@").at(-1);
  return domain ? `••••@${domain}` : null;
}

function maskPhone(phone?: string) {
  const digits = phone?.replace(/\D/g, "") ?? "";
  return digits.length >= 4 ? `•••• ${digits.slice(-4)}` : null;
}
