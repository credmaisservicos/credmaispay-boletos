import type { ReactNode } from "react";
import { AdminSettingsFormsGuard } from "@/components/operator/admin-settings";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const { membership, user } = await requireOperator();
  const canAdmin = operatorCan(membership.operator_role, "admin");
  return <AdminSettingsFormsGuard owner={user.id} canAdmin={canAdmin}>{children}</AdminSettingsFormsGuard>;
}
