import { AccountPanel, verifiedFactor } from "@/components/account-panel";
import { requireOperator } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";

export default async function OperatorAccountPage() {
  const { user, membership } = await requireOperator();
  return <AccountPanel email={user.email ?? "—"} role={membership.role} since={user.created_at ? formatDateTime(user.created_at) : undefined} factor={verifiedFactor(user.factors)} phoneFactor={verifiedFactor(user.factors, "phone")} />;
}
