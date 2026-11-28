export const ANONYMIZED_CUSTOMER_NAME = "Titular anonimizado";

export function isAnonymizedRegistration(customer: { full_name: string; phone: string; email: string | null }) {
  return customer.full_name === ANONYMIZED_CUSTOMER_NAME && customer.phone === "" && (customer.email ?? "") === "";
}
