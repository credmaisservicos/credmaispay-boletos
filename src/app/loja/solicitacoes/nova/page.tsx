import Link from "next/link";
import { ApplicationForm } from "@/components/application-form";
import { DEFAULT_PAYMENT_RATES_BPS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { requireStore } from "@/lib/store/context";
import { todayInBrazil } from "@/lib/ui/labels";

export default async function NewApplicationPage({ searchParams }: { searchParams: Promise<{ retomar?: string; cliente?: string }> }) {
  const { client } = await requireStore();
  const { retomar, cliente } = await searchParams;
  let initialRequestKey: string | undefined;
  let initialValues: Record<string, string> | undefined;

  if (retomar && /^[0-9a-f-]{36}$/i.test(retomar)) {
    const { data: application } = await client.from("applications")
      .select("id, request_key, customer_id, status, customer_waiting, proposed_sale_amount_cents, proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, sale_description")
      .eq("id", retomar)
      .maybeSingle();
    if (application && ["draft", "needs_information"].includes(application.status)) {
      const { data: customer } = await client.from("customers")
        .select("full_name, cpf, birth_date, phone, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents")
        .eq("id", application.customer_id)
        .maybeSingle();
      if (customer) {
        initialRequestKey = application.request_key;
        initialValues = {
          full_name: customer.full_name,
          cpf: customer.cpf,
          birth_date: customer.birth_date ?? "",
          phone: customer.phone,
          email: customer.email,
          postal_code: customer.postal_code ?? "",
          address_line: customer.address_line ?? "",
          address_number: customer.address_number ?? "",
          address_complement: customer.address_complement ?? "",
          neighborhood: customer.neighborhood ?? "",
          city: customer.city ?? "",
          state: customer.state ?? "",
          occupation: customer.occupation ?? "",
          monthly_income: customer.monthly_income_cents == null ? "" : (customer.monthly_income_cents / 100).toFixed(2),
          proposed_sale_amount: (application.proposed_sale_amount_cents / 100).toFixed(2),
          proposed_entry: (application.proposed_entry_cents / 100).toFixed(2),
          proposed_installment_count: String(application.proposed_installment_count),
          proposed_payment_frequency: application.proposed_payment_frequency,
          proposed_first_due_on: application.proposed_first_due_on,
          sale_description: application.sale_description ?? "",
          customer_waiting: application.customer_waiting ? "yes" : "no",
        };
      }
    }
  }

  // New proposal for an existing customer: prefill only the customer fields (a new request key is created).
  if (!initialValues && cliente && /^[0-9a-f-]{36}$/i.test(cliente)) {
    const { data: customer } = await client.from("customers")
      .select("full_name, cpf, birth_date, phone, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents")
      .eq("id", cliente).maybeSingle();
    if (customer) {
      initialValues = {
        full_name: customer.full_name, cpf: customer.cpf, birth_date: customer.birth_date ?? "", phone: customer.phone, email: customer.email,
        postal_code: customer.postal_code ?? "", address_line: customer.address_line ?? "", address_number: customer.address_number ?? "",
        address_complement: customer.address_complement ?? "", neighborhood: customer.neighborhood ?? "", city: customer.city ?? "",
        state: customer.state ?? "", occupation: customer.occupation ?? "",
        monthly_income: customer.monthly_income_cents == null ? "" : (customer.monthly_income_cents / 100).toFixed(2),
      };
    }
  }

  const { data: settings } = await client.from("platform_settings").select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps").eq("singleton", true).maybeSingle();
  const defaultPaymentRatesBps: Record<PaymentFrequency, number> = settings ? {
    monthly: settings.default_addon_rate_bps,
    weekly: settings.default_weekly_rate_bps,
    fortnightly: settings.default_fortnightly_rate_bps,
  } : DEFAULT_PAYMENT_RATES_BPS;

  return <div className="page-content">
      <div className="page-heading">
        <div><p className="eyebrow">{initialRequestKey ? "Complementar solicitação" : "Nova análise"}</p><h1>{initialRequestKey ? "Atualize a proposta" : initialValues?.full_name ? `Nova proposta para ${initialValues.full_name}` : "Cadastrar cliente"}</h1><p>Preencha a ficha e anexe os documentos. O operador recebe o pedido assim que o envio termina.</p></div>
        <Link href={initialRequestKey && retomar ? `/loja/solicitacoes/${retomar}` : "/loja/solicitacoes"} className="button-secondary">Cancelar</Link>
      </div>
      {initialRequestKey && <div className="info-banner">Os dados salvos foram preenchidos para facilitar a atualização. Anexe novamente os documentos atuais; os arquivos anteriores ficam registrados no histórico.</div>}
      <ApplicationForm initialRequestKey={initialRequestKey} initialValues={initialValues} defaultPaymentRatesBps={defaultPaymentRatesBps} today={todayInBrazil()} />
    </div>;
}
