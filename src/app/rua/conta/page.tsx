import Link from "next/link";
import { ArrowLeft, KeyRound, MonitorSmartphone, ShieldCheck, UserRound } from "lucide-react";
import { signOutOtherFieldDevices } from "@/app/actions/field";
import { verifiedFactor } from "@/components/account-panel";
import { ConfirmAction } from "@/components/confirm-action";
import { MessageFactorSettings } from "@/components/message-factor-settings";
import { SetPasswordForm } from "@/components/set-password-form";
import { TwoFactorSettings } from "@/components/two-factor-settings";
import { requireRole } from "@/lib/auth/access";
import { formatDateTime } from "@/lib/ui/labels";

/** Account and security settings for field sellers and coordinators (password, 2FA, active sessions). */
export default async function FieldAccountPage({ searchParams }: { searchParams: Promise<{ sessoes?: string }> }) {
  const { user } = await requireRole(["field_agent"]);
  const query = await searchParams;
  const email = user.email ?? "—";
  const totp = verifiedFactor(user.factors);
  const phoneFactor = verifiedFactor(user.factors, "phone");
  const protectedAccount = Boolean(totp || phoneFactor);

  return <div className="ob-page">
    <Link href="/rua" className="rua-link"><ArrowLeft size={16} aria-hidden /> Voltar ao início</Link>
    <header className="ob-hello om-rise">
      <div><p>Equipe de rua · Segurança</p><h1>Minha conta</h1></div>
    </header>
    {query.sessoes === "1" && <p className="capp-toast" role="status">Os outros aparelhos foram desconectados.</p>}
    {query.sessoes === "erro" && <p className="capp-toast is-bad" role="alert">Não foi possível desconectar os outros aparelhos. Tente novamente.</p>}

    <section className="ob-card ob-dark" aria-label="Situação da segurança">
      <div className="ob-head"><h2><ShieldCheck size={16} className="mr-1 inline" aria-hidden /> Verificação em duas etapas</h2><span className={`ob-chip${protectedAccount ? " is-on" : ""}`}>{protectedAccount ? "Ativada" : "Pendente"}</span></div>
      <p className="rua-empty">{protectedAccount ? "Sua conta está protegida por um segundo código ao entrar." : "Ative a verificação em duas etapas abaixo para proteger o acesso ao seu painel e aos dados dos clientes."}</p>
    </section>

    <section className="ob-card" aria-labelledby="rua-email-title">
      <h2 id="rua-email-title"><UserRound size={16} className="mr-1 inline" aria-hidden /> Dados de acesso</h2>
      <p className="rua-empty">E-mail atual: <strong>{email}</strong>{user.created_at ? ` · desde ${formatDateTime(user.created_at)}` : ""}</p>
      <p className="rua-empty">Para trocar o e-mail de acesso, fale com a coordenação ou com a CredMaisPay.</p>
    </section>

    <section className="ob-card" aria-labelledby="rua-password-title">
      <h2 id="rua-password-title"><KeyRound size={16} className="mr-1 inline" aria-hidden /> Trocar senha</h2>
      <p className="rua-empty">Use pelo menos 12 caracteres.</p>
      <SetPasswordForm email={user.email ?? ""} account />
    </section>

    <div id="conta-2fa"><TwoFactorSettings initialFactor={totp} /></div>
    <div id="conta-mensagem"><MessageFactorSettings initialFactor={phoneFactor} /></div>

    <section className="ob-card" id="aparelhos" aria-labelledby="rua-sessions-title">
      <h2 id="rua-sessions-title"><MonitorSmartphone size={16} className="mr-1 inline" aria-hidden /> Aparelhos conectados</h2>
      <p className="rua-empty">Esqueceu sua conta aberta em outro celular ou computador? Desconecte todos os outros aparelhos agora. Este continua conectado.</p>
      {user.last_sign_in_at && <p className="rua-empty">Última entrada com senha: <strong>{formatDateTime(user.last_sign_in_at)}</strong></p>}
      <ConfirmAction action={signOutOtherFieldDevices} hidden={{}} label="Sair de todos os outros aparelhos" warning="Qualquer outro aparelho usando sua conta precisará entrar novamente com senha e código." confirmLabel="Quero desconectar os outros aparelhos" />
    </section>
  </div>;
}
