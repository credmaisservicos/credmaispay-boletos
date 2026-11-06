import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

const TYPES = new Set(["invite", "signup", "email", "email_change", "recovery", "magiclink"]);

/** Landing page of e-mail links: the one-time token is only spent when the person presses the button. */
export default async function ConfirmLinkPage({ searchParams }: { searchParams: Promise<{ token_hash?: string; type?: string }> }) {
  const { token_hash: tokenHash = "", type = "" } = await searchParams;
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(tokenHash) || !TYPES.has(type)) redirect("/auth/erro?motivo=convite");
  const invite = type === "invite" || type === "signup";
  const changingEmail = type === "email_change";

  return <main className="auth-page">
    <section className="auth-brand-panel">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} priority />
      <div><h1>{invite ? <>Bem-vindo ao<br /><span>CredMaisPay.</span></> : <>Seu acesso.<br /><span>Com segurança.</span></>}</h1>
        <p>{changingEmail ? "Confirme o endereço para atualizar seu acesso." : invite ? "Você foi convidado para o CredMaisPay Boletos. Continue para criar a sua senha." : "Continue para criar uma nova senha."}</p></div>
    </section>
    <section className="auth-main"><div className="auth-card">
      <p className="eyebrow">Acesso CredMaisPay</p>
      <h2>{changingEmail ? "Confirmar troca de e-mail" : invite ? "Aceitar o convite" : "Criar nova senha"}</h2>
      <p>{changingEmail ? "Continue para confirmar este endereço. Se você recebeu outra confirmação no endereço atual, confirme também por lá." : "Toque em continuar. Na próxima tela você define a sua senha."}</p>
      <form method="post" action="/auth/confirm">
        <input type="hidden" name="token_hash" value={tokenHash} />
        <input type="hidden" name="type" value={type} />
        <button className="button-primary w-full" type="submit">Continuar</button>
      </form>
      <Link href="/entrar" className="auth-preview-link">Já tenho senha</Link>
    </div></section>
  </main>;
}
