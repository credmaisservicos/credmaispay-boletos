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
  saleAmountCents: number;
  paymentFrequency: PaymentFrequency;
  late_fee_bps: number | null;
  late_interest_monthly_bps: number | null;
};

/** Resolves sale → application → customer under the caller's RLS and preserves partial errors. */
export async function loadSaleContextResult(client: SupabaseClient, saleIds: string[]) {
  const contexts = new Map<string, SaleContext>();
  const { data: sales, error: salesError } = await selectByIds<Pick<SaleContext, "late_fee_bps" | "late_interest_monthly_bps"> & { id: string; application_id: string; sale_amount_cents: number; installment_count: number; payment_frequency: PaymentFrequency }>(
    client, "sales", "id, application_id, sale_amount_cents, installment_count, payment_frequency, late_fee_bps, late_interest_monthly_bps", saleIds,
  );
  if (!sales.length) return { contexts, error: salesError };
  const { data: applications, error: applicationsError } = await selectByIds<{ id: string; customer_id: string; protocol: string }>(
    client, "applications", "id, customer_id, protocol", sales.map((sale) => sale.application_id),
  );
  const { data: customers, error: customersError } = await selectByIds<{ id: string; full_name: string }>(
    client, "customers", "id, full_name", applications.map((application) => application.customer_id),
  );

  const applicationById = new Map(applications.map((application) => [application.id, application]));
  const customerById = new Map(customers.map((customer) => [customer.id, customer.full_name]));
  for (const sale of sales) {
    const application = applicationById.get(sale.application_id);
    contexts.set(sale.id, {
      saleId: sale.id,
      applicationId: sale.application_id,
      protocol: application?.protocol ?? "—",
      customerId: application?.customer_id ?? null,
      customerName: customerById.get(application?.customer_id ?? "") ?? "Cliente",
      installmentCount: sale.installment_count,
      saleAmountCents: sale.sale_amount_cents,
      paymentFrequency: sale.payment_frequency,
      late_fee_bps: sale.late_fee_bps,
      late_interest_monthly_bps: sale.late_interest_monthly_bps,
    });
  }
  return { contexts, error: salesError ?? applicationsError ?? customersError };
}

export async function loadSaleContexts(client: SupabaseClient, saleIds: string[]) {
  return (await loadSaleContextResult(client, saleIds)).contexts;
}
