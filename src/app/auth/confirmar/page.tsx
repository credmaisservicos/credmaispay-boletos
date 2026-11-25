import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "../../entrar/auth-card";

const TYPES = new Set(["invite", "signup", "email", "email_change", "recovery", "magiclink"]);

/** Landing page of e-mail links: the one-time token is only spent when the person presses the button. */
export default async function ConfirmLinkPage({ searchParams }: { searchParams: Promise<{ token_hash?: string; type?: string }> }) {
  const { token_hash: tokenHash = "", type = "" } = await searchParams;
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(tokenHash) || !TYPES.has(type)) redirect("/auth/erro?motivo=convite");
  const invite = type === "invite" || type === "signup";
  const changingEmail = type === "email_change";
  const title = changingEmail ? "Confirmar troca de e-mail" : invite ? "Aceitar o convite" : type === "recovery" ? "Recuperar sua senha" : type === "email" ? "Confirmar e-mail" : "Confirmar seu acesso";
  const description = changingEmail
    ? "Depois de confirmar este endereço, entre usando o e-mail novo. Se houver outra mensagem no endereço anterior, confirme por lá também."
    : "Depois de confirmar, você poderá definir sua senha de acesso.";
  const action = changingEmail ? "Confirmar novo e-mail" : invite ? "Confirmar convite" : type === "recovery" ? "Definir nova senha" : "Confirmar acesso";

  return <AuthCard title={title} description={description}>
    <form method="post" action="/auth/confirm">
      <input type="hidden" name="token_hash" value={tokenHash} />
      <input type="hidden" name="type" value={type} />
      <button className="button-primary w-full" type="submit">{action}</button>
    </form>
    <p className="form-microcopy mt-4">Recebeu este link de surpresa? Feche esta página e confirme com o responsável pela conta.</p>
    <Link href="/entrar" className="auth-forgot-link">Ir para entrar</Link>
  </AuthCard>;
}
