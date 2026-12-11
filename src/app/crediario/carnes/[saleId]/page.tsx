import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { z } from "zod";
import { InstallApp } from "@/app/cliente/install-app";
import { ErrorNote } from "@/components/ui";
import { CarnetDocument, type CarnetBeneficiary, type CarnetCustomer, type CarnetInstallment, type CarnetSale, type CarnetStoreProfile } from "@/components/billing/carnet-document";
import { AppShell } from "@/components/app-shell";
import { PreviewStrip } from "@/components/preview-strip";
import { TopbarTools } from "@/components/shell/topbar-tools";
import { requireRole } from "@/lib/auth/access";
import { requireStore } from "@/lib/store/context";

export default async function SaleCarnetPage({ params, searchParams }: { params: Promise<{ saleId: string }>; searchParams: Promise<{ formato?: string }> }) {
  const pocket = (await searchParams).formato === "bolso";
  const roleContext = await requireRole(["operator", "store_admin", "store_staff"]);
  // Store users: same block rule as the store area (overdue setup redirects to the fee page).
  const { client, membership } = roleContext.membership.role === "operator" ? roleContext : await requireStore();
  const { saleId } = await params;
  if (!z.uuid().safeParse(saleId).success) notFound();
  const area = membership.role === "operator" ? "operator" : "store";
  const unavailable = <main className="portal-page"><section className="portal-card">
    <h1>Prévia do carnê indisponível</h1>
    <ErrorNote retry>Não foi possível consultar todos os dados para imprimir. Tente novamente antes de imprimir.</ErrorNote>
    <Link className="button-secondary" href={area === "operator" ? "/operador/cobrancas" : "/loja/solicitacoes"}>Voltar ao painel</Link>
  </section></main>;

  let saleQuery = client.from("sales")
    .select("id, store_id, application_id, sale_amount_cents, entry_cents, installment_count, payment_frequency, addon_rate_bps, total_installments_cents, entry_status, entry_paid_at, late_fee_bps, late_interest_monthly_bps")
    .eq("id", saleId);
  if (membership.store_id) saleQuery = saleQuery.eq("store_id", membership.store_id);
  const { data: sale, error: saleError } = await saleQuery.maybeSingle();
  if (saleError) return unavailable;
  if (!sale) notFound();

  const [{ data: application, error: applicationError }, { data: installments, error: installmentsError }, { data: store, error: storeError }, { data: contact }] = await Promise.all([
    client.from("applications").select("customer_id, protocol, sale_description")
      .eq("id", sale.application_id).eq("store_id", sale.store_id).maybeSingle(),
    client.from("installments").select("id, installment_number, due_on, amount_cents, status, boleto_url, digitable_line, agreement_id")
      .eq("sale_id", sale.id).eq("store_id", sale.store_id).order("installment_number", { ascending: true }),
    client.from("stores").select("name, legal_name, cnpj, phone, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state ").eq("id", sale.store_id).maybeSingle(),
    client.from("platform_settings").select("beneficiary_legal_name, beneficiary_cnpj, support_phone, support_email, beneficiary_address").eq("singleton", true).maybeSingle(),
  ]);
  const { data: agreementRows, error: agreementError } = await client.from("agreements").select("id, total_cents").eq("sale_id", sale.id).neq("status", "cancelled").order("created_at", { ascending: false }).limit(1);
  const { data: agreementItems, error: agreementItemsError } = agreementRows?.[0]
    ? await client.from("agreement_installments").select("id, number, is_entry, due_on, amount_cents, status, boleto_url, digitable_line").eq("agreement_id", agreementRows[0].id).order("number")
    : { data: [], error: null };
  const agreement = agreementRows?.[0] ? { total_cents: Number(agreementRows[0].total_cents), installments: (agreementItems ?? []).map((item) => ({ ...item, amount_cents: Number(item.amount_cents) })) } : null;
  const beneficiary: CarnetBeneficiary | null = contact ? { legal_name: contact.beneficiary_legal_name, cnpj: contact.beneficiary_cnpj, phone: contact.support_phone, email: contact.support_email, address: contact.beneficiary_address } : null;
  if (applicationError || installmentsError || storeError || agreementError || agreementItemsError) return unavailable;
  if (!application || !store || !installments?.length) notFound();

  const { data: customer, error: customerError } = await client.from("customers")
    .select("full_name, cpf").eq("id", application.customer_id).eq("store_id", sale.store_id).maybeSingle();
  if (customerError) return unavailable;
  if (!customer) notFound();
  // QR code of each issued boleto (SVG rendered on the server, printed on the payment slips).
  const qrSvgs: Record<string, string> = {};
  for (const item of installments ?? []) {
    if (item.status === "paid" || item.status === "cancelled" || !item.boleto_url?.startsWith("https://")) continue;
    try { qrSvgs[item.id] = await QRCode.toString(item.boleto_url, { type: "svg", margin: 0, width: 96, errorCorrectionLevel: "M" }); } catch { /* slip without QR */ }
  }
  const backHref = area === "operator" ? `/operador/solicitacoes/${sale.application_id}` : `/loja/solicitacoes/${sale.application_id}`;
  const storeProfile = store as CarnetStoreProfile;

  return <AppShell area={area} storeName={area === "store" ? store.name : undefined} role={membership.role}
    operatorRole={membership.operator_role}
    staffProfile={"staff_profile" in membership ? membership.staff_profile : null}
    staffPermissions={"staff_permissions" in membership ? membership.staff_permissions : null}
    operatorTools={area === "operator" && <><InstallApp variant="compact" operator /><TopbarTools /></>}>
    <PreviewStrip area={area} />
    <div className="page-content">
      <nav className="chip-row no-print !px-0" aria-label="Formato de impressão">
        <Link className="filter-chip" href={`/crediario/carnes/${sale.id}`} aria-current={pocket ? undefined : "true"}>Folha A4</Link>
        <Link className="filter-chip" href={`/crediario/carnes/${sale.id}?formato=bolso`} aria-current={pocket ? "true" : undefined}>Bolso (meia folha A5)</Link>
      </nav>
      <div className={`carnet-page ${pocket ? "carnet-pocket" : ""}`}>
        <CarnetDocument
          sale={sale as CarnetSale}
          customer={{ full_name: customer.full_name, cpf: customer.cpf, protocol: application.protocol, sale_description: application.sale_description } as CarnetCustomer}
          qrSvgs={qrSvgs}
          storeName={store.name}
          storeProfile={storeProfile}
          installments={(installments ?? []) as CarnetInstallment[]}
          backHref={backHref}
          beneficiary={beneficiary}
          agreement={agreement}
          latePolicy={sale.late_fee_bps === null ? null : { lateFeeBps: Number(sale.late_fee_bps), lateInterestMonthlyBps: Number(sale.late_interest_monthly_bps) }}
        />
      </div>
    </div>
  </AppShell>;
}
