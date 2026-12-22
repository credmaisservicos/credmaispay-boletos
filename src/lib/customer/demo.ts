import "server-only";
import { cookies } from "next/headers";
import type { CustomerInstallment, CustomerOverview } from "@/lib/customer/session";

/**
 * Read-only customer app demo (Google Play review and presentations). Only with ENABLE_PRODUCTION_DEMO_PREVIEW=true;
 * the data is fictitious and lives here in memory. No session, RPC or write reaches the database.
 */
export const CUSTOMER_DEMO_COOKIE = "cmp_cliente_demo";
export const CUSTOMER_DEMO_SECONDS = 2 * 60 * 60;
export const customerDemoEnabled = () => process.env.ENABLE_PRODUCTION_DEMO_PREVIEW === "true";

export async function customerDemoActive() {
  return customerDemoEnabled() && (await cookies()).get(CUSTOMER_DEMO_COOKIE)?.value === "1";
}

const day = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" })
  .format(new Date(Date.now() + offset * 86_400_000));

function installments(count: number, amount: number, firstDue: number, paid: number): CustomerInstallment[] {
  return Array.from({ length: count }, (_, index) => {
    const due = day(firstDue + index * 30);
    const isPaid = index < paid;
    return { number: index + 1, due_on: due, amount_cents: amount, status: isPaid ? "paid" : "open", paid_at: isPaid ? `${due}T12:00:00.000Z` : null,
      paid_amount_cents: isPaid ? amount : null, renegotiated: false, boleto_url: null, digitable_line: isPaid ? null : "00190.00009 01234.567893 00000.000000 1 00000000000000", has_boleto_charge: false, updated_cents: null };
  });
}

export function demoCustomerOverview(): CustomerOverview {
  return {
    cpf: "00000000191", name: "Cliente Demonstração", today: day(0), late_fee_bps: 200, late_interest_monthly_bps: 100,
    support: { phone: "(00) 0000-0000", email: "demonstracao@exemplo.com.br", legal_name: "Demonstração (dados fictícios)" },
    purchases: [
      { sale_id: "00000000-0000-4000-8100-000000000001", protocol: "DEMO-0001", product: "Geladeira Frost Free 410L", store: "Loja Demonstração", store_phone: null,
        created_at: `${day(-65)}T14:00:00.000Z`, status: "active", sale_amount_cents: 189900, entry_cents: 20000, entry_status: "paid", entry_paid_at: `${day(-65)}T14:05:00.000Z`, entry_pix: null,
        installment_count: 10, frequency: "monthly", addon_rate_bps: 250, total_installments_cents: 214900, contract: { status: "accepted", accepted_at: `${day(-65)}T14:10:00.000Z`, sha256: "0".repeat(64), body: "Contrato de demonstração com dados fictícios." },
        installments: installments(10, 21490, -35, 2), agreement: null },
      { sale_id: "00000000-0000-4000-8100-000000000002", protocol: "DEMO-0002", product: "Smart TV 50\"", store: "Loja Demonstração", store_phone: null,
        created_at: `${day(-200)}T10:00:00.000Z`, status: "paid", sale_amount_cents: 249000, entry_cents: 0, entry_status: "not_required", entry_pix: null,
        installment_count: 6, frequency: "monthly", addon_rate_bps: 180, total_installments_cents: 275400, contract: { status: "accepted", accepted_at: `${day(-200)}T10:05:00.000Z`, sha256: "0".repeat(64), body: "Contrato de demonstração com dados fictícios." },
        installments: installments(6, 45900, -170, 6), agreement: null },
    ],
    requests: [],
  };
}
