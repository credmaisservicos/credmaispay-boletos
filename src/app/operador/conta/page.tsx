import { AdminBadge, AdminMetric, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { OPERATOR_ROLE_LABELS } from "@/lib/operator/permissions";
import { vapidPublicKey } from "@/lib/push/send";
import { formatDateTime } from "@/lib/ui/labels";
import { AdminAccessEmailForm, AdminMessageFactorSettings, AdminPushToggle, AdminSetPasswordForm } from "./operator-account-controls";
import "./operator-account.css";
import { SettingsScreenHead } from "@/components/op/settings-proto";

export default async function OperatorAccountPage() {
  const { user, membership } = await requireOperator();
  const roleLabel = membership.operator_role ? OPERATOR_ROLE_LABELS[membership.operator_role] : "Operador";
  const email = user.email ?? "—";
  const phone = (user.factors ?? []).find((factor) => factor.status === "verified" && (factor.factor_type ?? "totp") === "phone");
  const phoneValue = phone && "phone" in phone && typeof phone.phone === "string" ? phone.phone : undefined;
  const phoneFactor = phone ? { id: phone.id, createdAt: phone.created_at, phone: phoneValue } : null;
  const pushKey = vapidPublicKey();
  return <AdminScreen width="readable">
    <SettingsScreenHead eyebrow="Minha conta" title={email} description="Sua conta no painel. A operação é de uma pessoa só: você vê tudo e decide tudo." />
    <div className="metrics"><AdminMetric label="Perfil" value={roleLabel} /><AdminMetric label="Verificação em duas etapas" value={phoneFactor ? <AdminBadge tone="success">Ativa</AdminBadge> : <AdminBadge tone="warning">Desativada</AdminBadge>} hint={phoneFactor ? `Ativa desde ${formatDateTime(phoneFactor.createdAt)}` : "Ative para proteger o acesso."} /><AdminMetric label="Acesso desde" value={user.created_at ? formatDateTime(user.created_at) : "—"} /></div>
    <AdminMessageFactorSettings initialFactor={phoneFactor} />
    {pushKey && <AdminPanel title="Avisos neste aparelho" description="Receba avisos de solicitações mesmo com o painel fechado."><AdminPushToggle publicKey={pushKey} /></AdminPanel>}
    <AdminPanel title="Dados de acesso" description="Seu perfil é definido pela equipe administradora."><dl className="a2-account-facts"><div><dt>E-mail atual</dt><dd>{email}</dd></div><div><dt>Perfil</dt><dd>{roleLabel}</dd></div></dl><AdminAccessEmailForm /></AdminPanel>
    <AdminPanel title="Trocar senha" description="Use pelo menos 12 caracteres. A alteração pode solicitar um código de confirmação."><AdminSetPasswordForm email={user.email ?? ""} /></AdminPanel>
  </AdminScreen>;
}
