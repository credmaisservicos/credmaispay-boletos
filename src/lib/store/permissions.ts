/** Staff profiles: gerente sells and sees finance; vendedor only sells; caixa only finance. The store admin can do everything. */
export type StoreCapability = "vender" | "financeiro";
export type StaffProfile = "gerente" | "vendedor" | "caixa";
export const STAFF_PROFILES: Record<StaffProfile, string> = { gerente: "Gerente (vende e vê o financeiro)", vendedor: "Vendedor (só vendas)", caixa: "Caixa (só financeiro)" };

/** Same rule as private.store_can() in the database, used to hide menus and gate pages. */
export function storeCan(membership: { role: string; staff_profile?: string | null }, capability: StoreCapability) {
  if (membership.role === "store_admin") return true;
  if (membership.role !== "store_staff") return false;
  const profile = membership.staff_profile ?? "gerente";
  return profile === "gerente" || (profile === "vendedor" && capability === "vender") || (profile === "caixa" && capability === "financeiro");
}
