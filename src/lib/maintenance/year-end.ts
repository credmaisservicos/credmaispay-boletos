export const YEAR_END_MAINTENANCE_ENDS_AT = Date.parse("2027-01-02T03:00:00.000Z");

export function isYearEndMaintenanceActive(now = Date.now(), environment = process.env.NODE_ENV) {
  return environment === "production" && now < YEAR_END_MAINTENANCE_ENDS_AT;
}

export function isYearEndMaintenanceAdminMembership(membership: {
  active?: boolean | null;
  role?: string | null;
  operator_role?: string | null;
} | null | undefined) {
  return membership?.active === true && membership.role === "operator" && membership.operator_role === "admin";
}
