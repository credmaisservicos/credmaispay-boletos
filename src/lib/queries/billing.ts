import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PaymentFrequency } from "@/lib/billing/payment-terms";
import { selectByIds } from "@/lib/queries/batch";

export type SaleContext = {
  saleId: string;
  applicationId: string;
  protocol: string;
  customerId: string | null;
  customerName: string;
  installmentCount: number;
  paymentFrequency: PaymentFrequency;
  late_fee_bps: number | null;
  late_interest_monthly_bps: number | null;
};

/** Resolves sale → application → customer for a set of sales, under the caller's RLS. */
export async function loadSaleContexts(client: SupabaseClient, saleIds: string[]) {
  const result = new Map<string, SaleContext>();
  const { data: sales } = await selectByIds<Pick<SaleContext, "late_fee_bps" | "late_interest_monthly_bps"> & { id: string; application_id: string; installment_count: number; payment_frequency: PaymentFrequency }>(
    client, "sales", "id, application_id, installment_count, payment_frequency, late_fee_bps, late_interest_monthly_bps", saleIds,
  );
  if (!sales.length) return result;
  const { data: applications } = await selectByIds<{ id: string; customer_id: string; protocol: string }>(
    client, "applications", "id, customer_id, protocol", sales.map((sale) => sale.application_id),
  );
  const { data: customers } = await selectByIds<{ id: string; full_name: string }>(
    client, "customers", "id, full_name", applications.map((application) => application.customer_id),
  );

  const applicationById = new Map(applications.map((application) => [application.id, application]));
  const customerById = new Map(customers.map((customer) => [customer.id, customer.full_name]));
  for (const sale of sales) {
    const application = applicationById.get(sale.application_id);
    result.set(sale.id, {
      saleId: sale.id,
      applicationId: sale.application_id,
      protocol: application?.protocol ?? "—",
      customerId: application?.customer_id ?? null,
      customerName: customerById.get(application?.customer_id ?? "") ?? "Cliente",
      installmentCount: sale.installment_count,
      paymentFrequency: sale.payment_frequency,
      late_fee_bps: sale.late_fee_bps,
      late_interest_monthly_bps: sale.late_interest_monthly_bps,
    });
  }
  return result;
}
