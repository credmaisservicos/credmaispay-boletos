import { AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";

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
  return (
    <AdminScreen width="readable">
      <AdminHeading
        eyebrow="Minha conta"
        title="Meu perfil"
        description="Sua conta no painel. A operação é de uma pessoa só: você vê tudo e decide tudo."
      />
      <AdminMetrics>
        <AdminMetric label="Perfil" value={roleLabel} hint="Acesso definido pela equipe" />
        <AdminMetric
          label="Verificação em duas etapas"
          value={phoneFactor ? "Ativa" : "Desativada"}
          hint={phoneFactor ? `Ativa desde ${formatDateTime(phoneFactor.createdAt)}` : "Ative para proteger o acesso."}
        />
        <AdminMetric label="Acesso desde" value={user.created_at ? formatDateTime(user.created_at) : "—"} hint="Conta do operador" />
      </AdminMetrics>
      <div className="grid-2">
        <AdminPanel title="Seus dados">
          <dl className="a2-account-facts">
            <div>
              <dt>E-mail atual</dt>
              <dd>{email}</dd>
            </div>
            <div>
              <dt>Perfil</dt>
              <dd>{roleLabel}</dd>
            </div>
          </dl>
          <div className="a2-account-settings">
            <AdminAccessEmailForm />
            <AdminSetPasswordForm email={user.email ?? ""} />
          </div>
        </AdminPanel>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <AdminPanel title="Segurança da conta">
            <AdminMessageFactorSettings initialFactor={phoneFactor} />
          </AdminPanel>
          {pushKey && (
            <AdminPanel title="Avisos neste aparelho" description="Receba avisos de solicitações mesmo com o painel fechado.">
              <AdminPushToggle publicKey={pushKey} />
            </AdminPanel>
          )}
        </div>
      </div>
    </AdminScreen>
  );
}
