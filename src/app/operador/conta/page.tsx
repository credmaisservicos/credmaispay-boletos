import { KeyRound, UserRound } from "lucide-react";
import { AccessEmailForm } from "@/components/access-email-form";
import { MessageFactorSettings } from "@/components/message-factor-settings";
import { PushToggle } from "@/components/push-toggle";
import { SetPasswordForm } from "@/components/set-password-form";
import { TwoFactorSettings } from "@/components/two-factor-settings";
import { verifiedFactor } from "@/components/account-panel";
import { CountUp } from "@/components/operator/count-up";
import { requireOperator } from "@/lib/operator/context";
import { OPERATOR_ROLE_LABELS } from "@/lib/operator/permissions";
import { vapidPublicKey } from "@/lib/push/send";
import { formatDateTime } from "@/lib/ui/labels";
import "./conta.css";

/** Profile of the signed-in operator with a guided checklist for the two-step verification. */
export default async function OperatorAccountPage() {
  const { user, membership } = await requireOperator();
  const email = user.email ?? "—";
  const factor = verifiedFactor(user.factors);
  const phoneFactor = verifiedFactor(user.factors, "phone");
  const pushKey = vapidPublicKey();
  const protections = Number(Boolean(factor)) + Number(Boolean(phoneFactor));
  const steps = [
    { title: "Verificação por aplicativo", done: Boolean(factor), text: factor ? "Ativa. Você usa o código do aplicativo a cada acesso." : "Instale um aplicativo autenticador e leia o QR code abaixo.", href: "#conta-2fa" },
    { title: "Verificação por mensagem", done: Boolean(phoneFactor), text: phoneFactor ? "Ativa. O código chega por mensagem no seu celular." : "Receba o código por mensagem. Serve de reserva se o aplicativo falhar.", href: "#conta-mensagem" },
  ];
  return <div className="page-content ob-page">
    <header className="ob-hello"><div><p>Minha conta</p><h1>{email}</h1></div></header>
    <div className="ob-grid ct-top">
      <section className="ob-card ob-dark ct-profile" aria-label="Perfil">
        <div className="ct-who"><span className="ob-ico" aria-hidden="true">{email.slice(0, 1).toUpperCase()}</span>
          <div><strong>{OPERATOR_ROLE_LABELS[membership.operator_role ?? "admin"] ?? "Operador"}</strong><small>Operador CredMaisPay{user.created_at ? ` · acesso desde ${formatDateTime(user.created_at)}` : ""}</small></div></div>
        <div className="ob-kpi"><div><strong className="ob-big"><CountUp value={protections} /> <span className="ob-label">de {steps.length}</span></strong><small>verificações em duas etapas ativas</small></div>
          <span className="ob-ticks" aria-hidden="true">{steps.map((step) => <i key={step.title} className={step.done ? "is-on" : undefined} />)}</span></div>
      </section>
      <section className="ob-card" aria-labelledby="ct-steps">
        <div className="ob-head"><div><h2 id="ct-steps">Proteja seu acesso</h2><p>Faça uma etapa de cada vez. Com ao menos uma ativa, só quem tem seu celular entra com a sua conta.</p></div></div>
        <ol className="ct-steps">{steps.map((step, index) => <li key={step.title} className={step.done ? "is-done" : undefined}>
          <span className="ct-num" aria-hidden="true">{step.done ? "✓" : index + 1}</span>
          <div><strong>{step.title} <span className="ct-state">{step.done ? "Ativa" : "Pendente"}</span></strong><small>{step.text}</small></div>
          {!step.done && <a className="ob-chip" href={step.href}>Ativar</a>}
        </li>)}</ol>
      </section>
    </div>
    <div className="ct-cols">
      <div className="ct-col">
        <div id="conta-2fa"><TwoFactorSettings initialFactor={factor} /></div>
        <div id="conta-mensagem"><MessageFactorSettings initialFactor={phoneFactor} /></div>
        {pushKey && <section className="detail-card"><PushToggle area="operator" publicKey={pushKey} /></section>}
      </div>
      <div className="ct-col">
        <section className="detail-card">
          <div className="form-panel-heading"><span className="form-step"><UserRound size={15} aria-hidden="true" /></span><div><h2>Dados de acesso</h2><p>Solicite a troca do seu e-mail abaixo. Para alterar o perfil, fale com um administrador.</p></div></div>
          <div className="detail-data-grid">
            <div className="data-item"><small>E-mail</small><strong>{email}</strong></div>
            <div className="data-item"><small>Perfil</small><strong>{OPERATOR_ROLE_LABELS[membership.operator_role ?? "admin"] ?? "Operador"}</strong></div>
          </div>
          <AccessEmailForm />
        </section>
        <section className="detail-card">
          <div className="form-panel-heading"><span className="form-step"><KeyRound size={15} aria-hidden="true" /></span><div><h2>Trocar senha</h2><p>Use pelo menos 12 caracteres.</p></div></div>
          <SetPasswordForm email={user.email ?? ""} />
        </section>
      </div>
    </div>
  </div>;
}
