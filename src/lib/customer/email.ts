export function isLegacyImportedCustomerEmail(cpf: string, email: string | null | undefined) {
  return /^\d{11}$/.test(cpf) && email === `sem-email+${cpf}@cliente.invalid`;
}

export function usableCustomerEmail(value: string | null | undefined) {
  const email = value?.trim();
  return email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && !/@cliente\.invalid$/i.test(email) ? email : null;
}
