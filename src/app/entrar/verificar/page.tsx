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
  if (!totpId && !phoneId) redirect("/inicio");
  return <main className="auth-page">
    <section className="auth-brand-panel">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} priority />
      <div>
        <h1>Verificação<br /><span>em duas etapas.</span></h1>
        <p>Sua conta está protegida por um código de 6 dígitos.</p>
      </div>
      <p className="!m-0 !text-xs !text-[var(--muted)]">Acesso restrito a lojas e operadores autorizados.</p>
    </section>
    <section className="auth-main">
      <div className="auth-card">
        <p className="eyebrow">CredMaisPay Boletos</p>
        <h2>Digite o código</h2>
        <p>{totpId && phoneId ? "Escolha como receber o código: aplicativo autenticador, WhatsApp ou e-mail." : phoneId ? "Escolha receber o código pelo WhatsApp ou pelo e-mail." : "Abra o aplicativo autenticador e informe o código de 6 dígitos."}</p>
        <VerifyForm totpId={totpId} phoneId={phoneId} />
      </div>
    </section>
  </main>;
}
