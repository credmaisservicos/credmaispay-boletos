import type { Metadata } from "next";
import { CredComprasIdentity } from "@/components/credcompras-identity";
import { connection } from "next/server";
import { ExternalLink, ShieldCheck } from "lucide-react";
import "@/styles/cliente-home.css";
import { CopyButton } from "@/components/copy-button";
import { BundlePix } from "@/app/cliente/(app)/bundle-pix";
import { InstallmentPix } from "@/app/cliente/(app)/installment-pix";
import { getBankConfig } from "@/lib/bank/asaas";
import { paymentLinkReceiptLabel, type PaymentLinkReceipt, type PaymentLinkReceipts } from "@/lib/customer/payment-link-receipts";
import { readPublicRpc } from "@/lib/supabase/public-rpc-view";
import { ErrorNote } from "@/components/ui";
import { FinanceSummary } from "@/components/finance-workspace";
import { formatCents, formatDateTime, formatDay } from "@/lib/ui/labels";

export const metadata: Metadata = { title: "Pagar parcela · CredCompras", robots: { index: false, follow: false }, referrer: "no-referrer" };

type Item = { number: number; due_on: string; amount_cents: number; updated_cents: number; boleto_url: string | null; digitable_line: string | null };
type PayLink = {
  customer_first_name: string; protocol: string; description: string | null; store_name: string; today: string;
  late_fee_bps: number; late_interest_monthly_bps: number; support_phone: string | null; support_email: string | null;
  installments: (Item & { has_boleto_charge: boolean; bundle_eligible?: boolean })[]; agreement_installments: (Item & { is_entry: boolean })[];
  open_cents: number; overdue_count: number; payment_paused?: boolean;
};

const percent = (bps: number) => `${(bps / 100).toFixed(2).replace(".", ",")}%`;

/** Boleto and digitable line of an item, when CredCompras registered them. */
function BoletoActions({ boleto, line }: { boleto: string | null; line: string | null }) {
  if (!boleto && !line) return null;
  return <div className="capp-pay-actions">
    {line && <CopyButton value={line} label="Copiar código do boleto" className="capp-button is-secondary" />}
    {boleto && <a className="capp-button is-secondary" href={boleto} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Abrir boleto</a>}
  </div>;
}

/**
 * Payment link sent in the reminders: pay one installment, or several overdue ones together, by Pix without
 * logging in. The secret link is the credential (checked by the database, expires in 7 days); it shows only the
 * first name. No session, no admin key here: the Pix routes create the charge.
 */
export default async function PayLinkPage({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  const [lookup, receiptLookup] = /^[A-Za-z0-9_-]{43}$/.test(token) ? await Promise.all([
    readPublicRpc<PayLink>("pay_link_view", { p_token: token }),
    readPublicRpc<PaymentLinkReceipts>("pay_link_receipts", { p_token: token }),
  ]) : [null, null];
  const data = lookup?.status === "ok" ? lookup.data : null;
  const receipts = receiptLookup?.status === "ok" ? receiptLookup.data : null;
  if (!data && receipts?.status === "ok" && receipts.receipts.length > 0) return <main className="portal-page">
    <ReceiptList token={token} items={receipts.receipts} />
  </main>;
  if (!data) return <main className="portal-page">
    <section className="portal-card"><CredComprasIdentity size="lg" />
      {lookup?.status === "unavailable" ? <>
        <h1>Não foi possível carregar os pagamentos</h1>
        <ErrorNote retry>Tente abrir este mesmo link novamente. Você também pode consultar os pagamentos no app.</ErrorNote>
      </> : receipts?.status === "expired" ? <><h1>Link de pagamento expirado</h1><p>No app do cliente, você pode consultar os recibos e pagar as parcelas em aberto.</p></>
        : <><h1>Link indisponível</h1><p>Entre no app do cliente com o seu CPF para consultar as suas parcelas e recibos.</p></>}
      <div className="inline-actions"><a className="button-primary" href="/cliente">Abrir o app do cliente</a></div></section>
  </main>;

  const canPay = data.payment_paused === false;
  const pix = canPay && Boolean(getBankConfig());
  const installments = data.installments.map((item) => ({ ...item, boleto_url: item.boleto_url?.startsWith("https://") ? item.boleto_url : null }));
  const agreements = data.agreement_installments.map((item) => ({ ...item, boleto_url: item.boleto_url?.startsWith("https://") ? item.boleto_url : null }));
  const overdue = installments.filter((item) => item.due_on < data.today);
  const bundleItems = overdue.filter((item) => item.bundle_eligible === true);
  const payable = canPay ? [
    ...installments.filter((item) => item.boleto_url || item.digitable_line || (pix && !item.has_boleto_charge))
      .map((item) => ({ ...item, id: `parcela-${item.number}`, label: `Parcela ${item.number}` })),
    ...agreements.filter((item) => item.boleto_url || item.digitable_line || pix)
      .map((item) => ({ ...item, id: `acordo-${item.number}`, label: item.is_entry ? "Entrada do acordo" : `Parcela ${item.number} do acordo` })),
  ].sort((a, b) => a.due_on.localeCompare(b.due_on)) : [];
  const first = payable[0];

  return <main className="portal-page">
    <section className="portal-card">
      <CredComprasIdentity size="lg" />
      <h1>Pagamentos da compra</h1>
      <p><strong>{data.store_name}</strong> · Protocolo {data.protocol}{data.description ? ` · ${data.description}` : ""}</p>
      <FinanceSummary label="Situação da compra" metrics={[
        { label: "Total em aberto", value: formatCents(data.open_cents), detail: "Inclui as parcelas em aberto desta compra e do acordo vigente, quando houver." },
        ...(first ? [{ label: first.due_on < data.today ? "Parcela vencida para pagar" : "Próxima parcela para pagar", value: formatCents(first.due_on < data.today ? first.updated_cents : first.amount_cents), detail: `${first.label} · ${formatDay(first.due_on)}` }] : []),
      ]} />
      {first && <div className="inline-actions"><a className="button-primary" href={`#${first.id}`}>Ver opções desta parcela</a></div>}
      {!canPay && <p className="status-explainer" role="status">{data.payment_paused === true
        ? "Pagamentos pausados durante a conferência ou atualização das cobranças. Aguarde antes de pagar novamente."
        : "Pagamentos pausados. Atualize este link ou consulte a situação no app do cliente."}</p>}
      {overdue.length > 0 && <p className="status-explainer">{overdue.length} parcela(s) vencida(s) da compra original. Após o vencimento incidem multa de {percent(data.late_fee_bps)} e juros de {percent(data.late_interest_monthly_bps)} ao mês.</p>}
      {!data.installments.length && !data.agreement_installments.length && <p role="status">Nenhuma parcela em aberto nesta compra.</p>}
      {canPay && !first && (data.installments.length > 0 || data.agreement_installments.length > 0) && <p className="status-explainer">Ainda não há uma forma de pagamento disponível neste link. Consulte a situação no app ou fale com a CredCompras.</p>}
      {canPay && !pix && (installments.length > 0 || agreements.length > 0) && <p className="status-explainer">O Pix está indisponível agora. Use o boleto, se houver, ou fale com a CredCompras.</p>}
    </section>

    {pix && bundleItems.length >= 2 && <section className="portal-card">
      <h2>Pagar vencidas juntas</h2>
      <p>Escolha parcelas vencidas da compra original para gerar um único Pix. As parcelas de acordo aparecem separadamente.</p>
      <BundlePix endpoint={`/pagar/${token}/pix-lote`} poll={false} items={bundleItems.map((item) => ({ number: item.number, label: `Parcela ${item.number}`, detail: `Venceu ${formatDay(item.due_on)} · ${formatCents(item.updated_cents)} hoje` }))} />
    </section>}

    {installments.length > 0 && <section className="portal-card">
      <h2>{agreements.length ? "Parcelas em aberto da compra original" : "Parcelas em aberto"}</h2>
      <ul className="portal-installments">{installments.map((item) => {
        const late = item.due_on < data.today;
        return <li key={item.number} id={`parcela-${item.number}`} tabIndex={-1} className={late ? "is-late" : ""}>
          <div className="portal-installment-head"><strong>Parcela {item.number}</strong><span className={`status-pill ${late ? "status-declined" : "status-pending"}`}>{late ? "Vencida" : "A vencer"}</span></div>
          <p>Vencimento {formatDay(item.due_on)} · {formatCents(item.amount_cents)}{late ? <> · <strong>hoje {formatCents(item.updated_cents)}</strong></> : null}</p>
          {pix && !item.has_boleto_charge && !item.boleto_url && !item.digitable_line && <InstallmentPix endpoint={`/pagar/${token}/pix`} number={item.number} primary item={`Parcela ${item.number} · ${data.protocol}`} poll={false} />}
          {canPay && <BoletoActions boleto={item.boleto_url} line={item.digitable_line} />}
        </li>;
      })}</ul>
    </section>}

    {agreements.length > 0 && <section className="portal-card">
      <h2>Acordo de renegociação</h2>
      <ul className="portal-installments">{agreements.map((item) => {
        const late = item.due_on < data.today;
        const label = item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`;
        return <li key={`a-${item.number}`} id={`acordo-${item.number}`} tabIndex={-1} className={late ? "is-late" : ""}>
          <div className="portal-installment-head"><strong>{label}</strong><span className={`status-pill ${late ? "status-declined" : "status-pending"}`}>{late ? "Vencida" : "A vencer"}</span></div>
          <p>Vencimento {formatDay(item.due_on)} · {formatCents(item.amount_cents)}{late ? <> · <strong>hoje {formatCents(item.updated_cents)}</strong></> : null}</p>
          {pix && !item.boleto_url && !item.digitable_line && <InstallmentPix endpoint={`/pagar/${token}/pix`} number={item.number} agreement primary item={`${label} · ${data.protocol}`} poll={false} />}
          {canPay && <BoletoActions boleto={item.boleto_url} line={item.digitable_line} />}
        </li>;
      })}</ul>
    </section>}

    {receipts?.status === "ok" && receipts.receipts.length > 0 && <ReceiptList token={token} items={receipts.receipts} />}
    {receiptLookup?.status === "unavailable" && <section className="portal-card">
      <ErrorNote retry>Não foi possível consultar os recibos. Você também pode buscá-los no <a href="/cliente/documentos">app do cliente</a>.</ErrorNote>
    </section>}

    <section className="portal-card portal-contact">
      <h2>Dúvidas sobre pagamento</h2>
      <p>O Pix é da <strong>CredCompras</strong>. Se você acabou de pagar, aguarde a confirmação e consulte o app antes de pagar novamente.</p>
      {(data.support_phone || data.support_email) && <p>Atendimento: {[data.support_phone, data.support_email].filter(Boolean).join(" · ")}</p>}
      <p>Quer ver todas as compras ou pedir um acordo? <a className="table-link" href="/cliente">Abra o app do cliente</a>.</p>
      <p className="privacy-note"><ShieldCheck size={14} /> Link pessoal, válido por 7 dias. Não compartilhe. <a href="/termos">Termos de uso</a> · <a href="/privacidade">Privacidade</a></p>
    </section>
  </main>;
}

function ReceiptList({ token, items }: { token: string; items: PaymentLinkReceipt[] }) {
  return <section className="portal-card">
      <h2>Recibos de pagamentos confirmados</h2>
      <ul className="portal-installments">{items.map((receipt) => {
        const label = paymentLinkReceiptLabel(receipt);
        return <li key={`${receipt.kind}-${receipt.item_id}`}>
          <strong>{label}</strong>
          <p>{formatCents(receipt.paid_amount_cents)} · {formatDateTime(receipt.paid_at)}</p>
          {receipt.items && <p>Parcelas {receipt.items.map(item => item.number).join(", ")}</p>}
          <a className="table-link" href={`/pagar/${token}/recibo?item=${receipt.item_id}&tipo=${receipt.kind}`} aria-label={`Baixar recibo de ${label.toLocaleLowerCase("pt-BR")}`}>Baixar recibo</a>
        </li>;
      })}</ul>
      <p><a className="table-link" href="/cliente/documentos">Acessar os recibos completos no app</a></p>
    </section>;
}
