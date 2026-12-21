import { AdminScreen } from "@/components/operator/admin-ui";
import { ProtoCard, ProtoHead, ProtoMetric } from "@/components/op/proto-primitives";
import { requireOperator } from "@/lib/operator/context";
import { OPERATOR_ROLE_LABELS } from "@/lib/operator/permissions";
import { vapidPublicKey } from "@/lib/push/send";
import { formatDateTime } from "@/lib/ui/labels";
import { AdminAccessEmailForm, AdminMessageFactorSettings, AdminPushToggle, AdminSetPasswordForm } from "./operator-account-controls";
import "./operator-account.css";

export default async function OperatorAccountPage() {
  const { user, membership } = await requireOperator();
  const roleLabel = membership.operator_role ? OPERATOR_ROLE_LABELS[membership.operator_role] : "Operador";
  const email = user.email ?? "—";
  const phone = (user.factors ?? []).find((factor) => factor.status === "verified" && (factor.factor_type ?? "totp") === "phone");
  const phoneValue = phone && "phone" in phone && typeof phone.phone === "string" ? phone.phone : undefined;
  const phoneFactor = phone ? { id: phone.id, createdAt: phone.created_at, phone: phoneValue } : null;
  const pushKey = vapidPublicKey();
  return <AdminScreen width="readable">
    <ProtoHead eyebrow="Minha conta" title="Meu perfil" lede="Sua conta no painel. A operação é de uma pessoa só: você vê tudo e decide tudo." />
    <div className="metrics"><ProtoMetric label="Perfil" value={roleLabel} note="Acesso definido pela equipe" /><ProtoMetric label="Verificação em duas etapas" value={phoneFactor ? "Ativa" : "Desativada"} note={phoneFactor ? `Ativa desde ${formatDateTime(phoneFactor.createdAt)}` : "Ative para proteger o acesso."} /><ProtoMetric label="Acesso desde" value={user.created_at ? formatDateTime(user.created_at) : "—"} note="Conta do operador" /></div>
    <div className="grid-2"><ProtoCard title="Seus dados"><dl className="a2-account-facts"><div><dt>E-mail atual</dt><dd>{email}</dd></div><div><dt>Perfil</dt><dd>{roleLabel}</dd></div></dl><div className="row-actions"><AdminAccessEmailForm /><AdminSetPasswordForm email={user.email ?? ""} /></div></ProtoCard><div style={{ display: "flex", flexDirection: "column", gap: 14 }}><ProtoCard title="Segurança da conta"><AdminMessageFactorSettings initialFactor={phoneFactor} /></ProtoCard>{pushKey && <ProtoCard title="Avisos neste aparelho" subtitle="Receba avisos de solicitações mesmo com o painel fechado."><AdminPushToggle publicKey={pushKey} /></ProtoCard>}</div></div>
  </AdminScreen>;
}
