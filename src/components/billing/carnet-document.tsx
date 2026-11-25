import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { PrintCarnetButton } from "@/components/billing/print-carnet-button";
import { CarnetStubs } from "@/components/billing/carnet-stubs";
import { PAYMENT_FREQUENCY_LABELS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { todayInBrazil } from "@/lib/ui/labels";

export type CarnetSale = {
  sale_amount_cents: number;
  entry_cents: number;
  installment_count: number;
  payment_frequency: PaymentFrequency;
  addon_rate_bps: number;
  total_installments_cents: number;
  entry_status?: string;
  entry_paid_at?: string | null;
};

/** CredMaisPay contact printed on the carnet (configured by the operator; empty fields are hidden). */
export type CarnetBeneficiary = { legal_name: string; cnpj: string; phone: string; email: string; address?: string | null };

export type CarnetCustomer = {
  full_name: string;
  protocol: string;
  sale_description: string | null;
  cpf?: string | null;
};

export type CarnetStoreProfile = {
  legal_name: string | null;
  cnpj: string | null;
  phone: string | null;
  email: string | null;
  postal_code: string | null;
  address_line: string | null;
  address_number: string | null;
  address_complement: string | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
};

export type CarnetInstallment = {
  id: string;
  installment_number: number;
  due_on: string;
  amount_cents: number;
  status: string;
  boleto_url: string | null;
  digitable_line: string | null;
  agreement_id?: string | null;
};

type CarnetDocumentProps = {
  sale: CarnetSale;
  customer: CarnetCustomer;
  storeName: string;
  storeProfile?: CarnetStoreProfile;
  installments: CarnetInstallment[];
  backHref: string;
  demo?: boolean;
  beneficiary?: CarnetBeneficiary | null;
  /** Fine and monthly interest after the due date, in basis points. */
  latePolicy?: { lateFeeBps: number; lateInterestMonthlyBps: number } | null;
  /** Active or paid renegotiation that replaced some installments. */
  /** QR codes (SVG) of the boletos, by installment id, generated on the server. */
  qrSvgs?: Record<string, string>;
  agreement?: { total_cents: number; installments: { id: string; number: number; is_entry: boolean; due_on: string; amount_cents: number; status: string; boleto_url: string | null; digitable_line: string | null }[] } | null;
};

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeZone: "UTC" });
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });

export function CarnetDocument({ sale, customer, storeName, storeProfile, installments, backHref, demo = false, beneficiary, latePolicy, agreement, qrSvgs }: CarnetDocumentProps) {
  const financedPrincipal = sale.sale_amount_cents - sale.entry_cents;
  const addonCents = Math.max(0, sale.total_installments_cents - financedPrincipal);
  const feePerInstallmentCents = Math.round(sale.sale_amount_cents * sale.addon_rate_bps / 10000);
  const totalSaleCents = sale.entry_cents + sale.total_installments_cents;

  return <div className="carnet-view">
    <div className="carnet-toolbar no-print">
      <Link href={backHref} className="button-secondary"><ArrowLeft size={14} /> Voltar</Link>
      <PrintCarnetButton />
    </div>

    <article className="carnet-document">
      <div className="carnet-brandbar">
        <Image className="carnet-credmais-logo" src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} priority />
        <div className="carnet-store-brand">
          <small>Compra realizada em</small>
          <span>{storeName}</span>
        </div>
      </div>
      <header className="carnet-header">
        <div>
          <p className="eyebrow">{demo ? "Demonstração" : "Carnê de pagamento · crediário"}</p>
          <h1>{demo ? "Exemplo de carnê" : "Parcelas da sua compra"}</h1>
          <p className="carnet-subtitle">{demo ? "Dados fictícios. Sem validade para pagamento." : "Confira os valores, vencimentos e boletos desta venda."} Modalidade {PAYMENT_FREQUENCY_LABELS[sale.payment_frequency].toLocaleLowerCase("pt-BR")}.</p>
        </div>
        <div className="carnet-protocol"><span>Protocolo</span><strong>{customer.protocol}</strong></div>
      </header>

      <section className="carnet-parties" aria-label="Dados da venda">
        <div><span>Administradora do crediário</span><strong>CredMaisPay</strong>
          {beneficiary?.legal_name && <small>{beneficiary.legal_name}</small>}
          {beneficiary?.cnpj && <small>CNPJ {formatCnpj(beneficiary.cnpj)}</small>}
          {beneficiary?.phone && <small>Atendimento {beneficiary.phone}</small>}
          {beneficiary?.email && <small>{beneficiary.email}</small>}
          {beneficiary?.address && <small>{beneficiary.address}</small>}
          <small>Recebe as parcelas em nome da loja vendedora.</small></div>
        <div><span>Loja vendedora</span><strong>{storeName}</strong>
          {storeProfile?.legal_name && <small>{storeProfile.legal_name}</small>}
          {storeProfile?.cnpj && <small>CNPJ {formatCnpj(storeProfile.cnpj)}</small>}
          {storeProfile?.phone && <small>Telefone {storeProfile.phone}</small>}
          {storeProfile?.email && <small>{storeProfile.email}</small>}
          {storeAddress(storeProfile) && <small>{storeAddress(storeProfile)}</small>}
        </div>
        <div><span>Cliente</span><strong>{customer.full_name}</strong></div>
        <div><span>Produto ou serviço</span><strong>{customer.sale_description?.trim() || "Compra no crediário"}</strong></div>
      </section>

      <section className="carnet-summary" aria-label="Resumo financeiro">
        <Summary label="Valor da compra" value={currency.format(sale.sale_amount_cents / 100)} />
        <Summary label={sale.entry_cents > 0 && sale.entry_status ? `Entrada (${sale.entry_status === "paid" ? `paga${sale.entry_paid_at ? ` em ${new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(sale.entry_paid_at))}` : ""}` : sale.entry_status === "cancelled" ? "cancelada" : "pendente, Pix da CredMaisPay"})` : "Entrada"} value={currency.format(sale.entry_cents / 100)} />
        <Summary label="Frequência" value={PAYMENT_FREQUENCY_LABELS[sale.payment_frequency]} />
        <Summary label={`Acréscimo por parcela (${percent.format(sale.addon_rate_bps / 10000)})`} value={currency.format(feePerInstallmentCents / 100)} />
        <Summary label={`Acréscimo total (${sale.installment_count} parcelas)`} value={currency.format(addonCents / 100)} />
        <Summary label="Total das parcelas" value={currency.format(sale.total_installments_cents / 100)} strong />
      </section>

      <div className="carnet-total"><span>Total da compra com entrada</span><strong>{currency.format(totalSaleCents / 100)}</strong></div>

      <section className={demo ? "carnet-installments" : "carnet-installments print-hide"} aria-labelledby="carnet-installments-title">
        <div className="carnet-section-heading">
          <div><p className="eyebrow">Seu calendário</p><h2 id="carnet-installments-title">Parcelas e vencimentos</h2></div>
          <span className="count-pill">{installments.length} parcelas</span>
        </div>
        <div className="overflow-x-auto">
          <table className="installment-table carnet-table">
            <thead><tr><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Status</th>{!demo && <th>Boleto</th>}</tr></thead>
            <tbody>{installments.map((item) => {
              const boletoUrl = item.boleto_url?.startsWith("https://") ? item.boleto_url : null;
              const status = item.status === "paid" ? "Pago" : item.status === "cancelled" ? (item.agreement_id ? "Renegociado (ver acordo)" : "Cancelado") : installmentStatus(item.status, item.due_on);
              return <tr key={item.id}>
                <td>{String(item.installment_number).padStart(2, "0")} / {String(sale.installment_count).padStart(2, "0")}</td>
                <td>{date.format(new Date(`${item.due_on}T00:00:00Z`))}</td>
                <td className="font-bold">{currency.format(item.amount_cents / 100)}</td>
                <td>{demo && item.status === "paid" ? "Pagamento simulado" : demo && item.status === "issued" ? "Emissão simulada" : status}</td>
                {!demo && <td>{boletoUrl && item.status !== "paid" && item.status !== "cancelled"
                  ? <a className="carnet-boleto-link" href={boletoUrl} target="_blank" rel="noopener noreferrer">Abrir boleto <ExternalLink size={12} /></a>
                  : <span className="text-muted">{item.status === "paid" ? "Quitada" : "Ainda não emitido"}</span>}
                </td>}
              </tr>;
            })}</tbody>
          </table>
        </div>
      </section>

      {!demo && agreement && agreement.installments.length > 0 && <section className="carnet-lines" aria-label="Acordo de renegociação">
        <h2>Acordo de renegociação · {currency.format(agreement.total_cents / 100)}</h2>
        <p>As parcelas marcadas como renegociadas foram substituídas por estas:</p>
        {agreement.installments.map((item) => <p key={item.id}><strong>{item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`}</strong> · vence {new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(`${item.due_on}T12:00:00Z`))} · {currency.format(item.amount_cents / 100)} · {item.status === "paid" ? "paga" : item.status === "cancelled" ? "cancelada" : "em aberto"}{item.status === "open" && item.digitable_line ? ` · linha digitável: ${item.digitable_line}` : ""}</p>)}
      </section>}
      {!demo && <>
        <CarnetStubs installments={installments} installmentCount={sale.installment_count} storeName={storeName} customerName={customer.full_name} customerCpf={customer.cpf}
          protocol={customer.protocol} beneficiaryName={beneficiary?.legal_name || "CredMaisPay"} latePolicy={latePolicy} qrSvgs={qrSvgs} />
        <p className="carnet-note">Este carnê é um demonstrativo da venda e das parcelas. Os boletos são emitidos pela CredMaisPay, administradora do crediário, em nome da loja vendedora; pague somente pelos boletos e linhas digitáveis indicados aqui. Em caso de dúvida sobre um pagamento, fale com a CredMaisPay ou com a loja vendedora.{latePolicy && (latePolicy.lateFeeBps > 0 || latePolicy.lateInterestMonthlyBps > 0) ? ` Após o vencimento incidem multa de ${(latePolicy.lateFeeBps / 100).toFixed(2).replace(".", ",")}% e juros de ${(latePolicy.lateInterestMonthlyBps / 100).toFixed(2).replace(".", ",")}% ao mês, proporcionais aos dias de atraso.` : ""}</p>
      </>}
      {!demo && installments.some((item) => item.digitable_line && item.status !== "paid" && item.status !== "cancelled") && <section className="carnet-lines" aria-label="Linhas digitáveis dos boletos">
        <h2>Linhas digitáveis</h2>
        {installments.filter((item) => item.digitable_line && item.status !== "paid" && item.status !== "cancelled").map((item) => <p key={item.id}><strong>Parcela {item.installment_number}:</strong> {item.digitable_line}</p>)}
      </section>}
    </article>
  </div>;
}

function formatCnpj(value: string) {
  const digits = value.replace(/\D/g, "");
  return digits.length === 14 ? digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : value;
}

function storeAddress(store?: CarnetStoreProfile) {
  if (!store) return "";
  const street = [store.address_line, store.address_number, store.address_complement].filter(Boolean).join(", ");
  const locality = [store.neighborhood, store.city, store.state].filter(Boolean).join(" · ");
  const cityState = [store.city, store.state].filter(Boolean).join("/");
  const postal = store.postal_code ? `CEP ${store.postal_code.replace(/^(\d{5})(\d{3})$/, "$1-$2")}` : "";
  return [street, locality || cityState, postal].filter(Boolean).join(" · ");
}

function Summary({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <div className={strong ? "carnet-summary-item is-strong" : "carnet-summary-item"}><span>{label}</span><strong>{value}</strong></div>;
}

function installmentStatus(status: string, dueOn: string) {
  if (status === "overdue" || (status !== "paid" && status !== "cancelled" && dueOn < todayInBrazil())) return "Vencido";
  const labels: Record<string, string> = { scheduled: "Programada", issued: "Boleto emitido", sent: "Boleto enviado", failed: "Emissão pendente" };
  return labels[status] ?? status;
}
