import { addPaymentDays } from "@/lib/billing/payment-terms";
import { demoSeedRequests, demoStorageKey, type DemoRequest } from "@/lib/demo/model";

export function makeDemoRows() {
  const now = new Date();
  const validUntil = addPaymentDays(now, 7);
  const firstDueOn = addPaymentDays(now, 14);
  return demoSeedRequests.map((row) => ({
    ...row,
    firstDueOn,
    application: row.application.approvedTerms ? {
      ...row.application,
      approvedTerms: { ...row.application.approvedTerms, validUntil },
    } : row.application,
  }));
}

export function readDemoRows(storage: Pick<Storage, "getItem">): DemoRequest[] {
  try {
    const stored = storage.getItem(demoStorageKey);
    const rows: unknown = stored ? JSON.parse(stored) : null;
    if (Array.isArray(rows) && rows.every((row) => row
      && typeof row.customerName === "string"
      && typeof row.application?.id === "string"
      && typeof row.application?.storeId === "string"
      && typeof row.application?.status === "string"
      && (row.application.installments === undefined || Array.isArray(row.application.installments)))) return rows;
  } catch {
    // Use the examples when the browser has no readable local scenario.
  }
  return makeDemoRows();
}
