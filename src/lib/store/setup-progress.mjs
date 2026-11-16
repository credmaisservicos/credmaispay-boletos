/** @param {{addressLine?: string | null, phone?: string | null, whatsapp?: string | null, productCount?: number, submittedApplicationsCount?: number}} values */
export function storeSetupProgress({ addressLine, phone, whatsapp, productCount = 0, submittedApplicationsCount = 0 }) {
  const hasRequest = submittedApplicationsCount > 0;
  return {
    storeData: Boolean(addressLine && (whatsapp || phone)),
    product: productCount > 0,
    simulation: hasRequest,
    request: hasRequest,
  };
}
