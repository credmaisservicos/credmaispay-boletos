import { AccountPanel, verifiedFactor } from "@/components/account-panel";
import { requireStore } from "@/lib/store/context";
import { formatDateTime } from "@/lib/ui/labels";

export default async function StoreAccountPage() {
  const { user, membership, storeName } = await requireStore(true);
  return <AccountPanel email={user.email ?? "—"} role={membership.role} storeName={storeName} since={user.created_at ? formatDateTime(user.created_at) : undefined} factor={verifiedFactor(user.factors)} />;
}
