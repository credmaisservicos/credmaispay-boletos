import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Printer } from "lucide-react";
import { CarnetDocument, type CarnetInstallment, type CarnetSale, type CarnetStoreProfile } from "@/components/billing/carnet-document";

/**
 * First page of the carnet, scaled down, before printing (store sale screens). Same component as the
 * printable carnet; read with the user's session (RLS scopes it to the store). Without QR codes and the
 * renegotiation block: those only matter on paper, which the link opens.
 */
export async function CarnetPreview({ client, saleId }: { client: SupabaseClient; saleId: string }) {
  const { data: sale } = await client.from("sales")
    .select("id, store_id, application_id, sale_amount_cents, entry_cents, installment_count, payment_frequency, addon_rate_bps, total_installments_cents, entry_status, entry_paid_at")
    .eq("id", saleId).maybeSingle();
  if (!sale) return null;
  const [{ data: application }, { data: installments }, { data: store }] = await Promise.all([
    client.from("applications").select("customer_id, protocol, sale_description").eq("id", sale.application_id).eq("store_id", sale.store_id).maybeSingle(),
    client.from("installments").select("id, installment_number, due_on, amount_cents, status, boleto_url, digitable_line, agreement_id").eq("sale_id", sale.id).eq("store_id", sale.store_id).order("installment_number"),
    client.from("stores").select("name, legal_name, cnpj, phone, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state").eq("id", sale.store_id).maybeSingle(),
  ]);
  if (!application || !store || !installments?.length) return null;
  const { data: customer } = await client.from("customers").select("full_name").eq("id", application.customer_id).eq("store_id", sale.store_id).maybeSingle();
  if (!customer) return null;

  return <section className="ob-card carnet-preview-card no-print" aria-labelledby="carnet-preview-title">
    <h2 id="carnet-preview-title">Prévia do carnê</h2>
    {/* Picture only: the real carnet (with boletos and QR codes) opens from the link below. */}
    <div className="carnet-preview" aria-hidden="true" inert>
      <div className="carnet-preview-page">
        <CarnetDocument sale={sale as CarnetSale} customer={{ full_name: customer.full_name, protocol: application.protocol, sale_description: application.sale_description }}
          storeName={store.name} storeProfile={store as CarnetStoreProfile} installments={installments as CarnetInstallment[]} backHref="#" />
      </div>
    </div>
    <Link className="ob-btn" href={`/crediario/carnes/${sale.id}`}><Printer size={16} aria-hidden /> Abrir carnê para imprimir</Link>
  </section>;
}
