import { AccessEmailForm } from "@/components/access-email-form";
import { KeyRound, UserRound } from "lucide-react";
import { SetPasswordForm } from "@/components/set-password-form";
import { MessageFactorSettings } from "@/components/message-factor-settings";
import { TwoFactorSettings } from "@/components/two-factor-settings";
import { PushToggle } from "@/components/push-toggle";
import { vapidPublicKey } from "@/lib/push/send";

const ROLE_LABELS: Record<string, string> = { operator: "Operador CredMaisPay", store_admin: "Responsável da loja", store_staff: "Funcionário da loja" };

/** "Minha conta" content, shared by the store and operator panels (each has its own route). */
export function AccountPanel({ email, role, storeName, since, factor = null, phoneFactor = null, guidedMessageFactor = false }: { email: string; role: string; storeName?: string; since?: string; factor?: { id: string; createdAt: string } | null; phoneFactor?: { id: string; createdAt: string; phone?: string } | null; guidedMessageFactor?: boolean }) {
  const pushKey = vapidPublicKey();
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Minha conta</p><h1>{email}</h1><p>{ROLE_LABELS[role] ?? role}{storeName ? ` · ${storeName}` : ""}</p></div></div>
    <div className="detail-main">
      <section className="detail-card">
        <div className="form-panel-heading"><span className="form-step"><UserRound size={15} /></span><div><h2>Dados de acesso</h2><p>Solicite a troca do seu e-mail abaixo. Para alterar o perfil, fale com o responsável da loja ou com a CredMaisPay.</p></div></div>
        <div className="detail-data-grid">
          <div className="data-item"><small>E-mail</small><strong>{email}</strong></div>
          <div className="data-item"><small>Perfil</small><strong>{ROLE_LABELS[role] ?? role}</strong></div>
          {storeName && <div className="data-item"><small>Loja</small><strong>{storeName}</strong></div>}
          {since && <div className="data-item"><small>Acesso desde</small><strong>{since}</strong></div>}
        </div>
        <AccessEmailForm />
      </section>
      <section className="detail-card">
        <div className="form-panel-heading"><span className="form-step"><KeyRound size={15} /></span><div><h2>Trocar senha</h2><p>Use pelo menos 12 caracteres.</p></div></div>
        <SetPasswordForm />
      </section>
      <TwoFactorSettings initialFactor={factor} />
      <MessageFactorSettings initialFactor={phoneFactor} guided={guidedMessageFactor} />
      {pushKey && <section className="detail-card"><PushToggle area={role === "operator" ? "operator" : "store"} publicKey={pushKey} /></section>}
    </div>
  </div>;
}

/** Verified factor of one type (TOTP app or phone message) of the signed-in user, for the 2FA settings. */
export function verifiedFactor(factors: { id: string; status: string; factor_type?: string; created_at: string; phone?: string }[] | undefined | null, type: "totp" | "phone" = "totp") {
  const factor = (factors ?? []).find((item) => item.status === "verified" && (item.factor_type ?? "totp") === type);
  return factor ? { id: factor.id, createdAt: factor.created_at, phone: factor.phone } : null;
}
