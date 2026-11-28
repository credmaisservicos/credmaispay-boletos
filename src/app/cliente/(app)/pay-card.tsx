import { CheckCircle2, Clock3, ExternalLink, FileSearch, QrCode, Receipt } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { dayLong, money } from "./format";
import { ShareBoleto } from "./share-boleto";
import { BoletoBarcode, barcodeFromLine } from "./barcode";
import { InstallmentPix } from "./installment-pix";
import { PixQr } from "@/components/billing/pix-qr";
import { PixCode } from "./pix-code";
import { PixPoll } from "./pix-poll";
import { getBankConfig } from "@/lib/bank/asaas";
import { entryCardLink } from "@/lib/billing/entry-payment";
import { supportHref } from "./navigation.mjs";

export type PayCardProps = {
  id?: string;
  title: string;
  subtitle?: string;
  due_on: string;
  amount_cents: number;
  state: "open" | "late" | "paid" | "agreement" | "cancelled";
  lateDays?: number;
  boleto_url?: string | null;
  digitable_line?: string | null;
  /** From the database, including charges whose boleto URL is not available yet. */
  has_boleto_charge?: boolean;
  pix?: string | null;
  pixExpiresAt?: string | null;
  paidText?: string;
  highlight?: boolean;
  /** Today (YYYY-MM-DD) to show "vence em X dias". */
  today?: string;
  /** Installment (or agreement installment) that can be paid by Pix in the app (charge created on demand). */
  pixFor?: { saleId: string; number: number; agreement?: boolean };
  /** Purchase of this item: shows "already paid? send the proof". */
  saleId?: string;
  /** Open "comprovante" request for this purchase. */
  proofPending?: boolean;
  proofHref?: string;
  /** Provider cancellations are still being reconciled for this purchase. */
  paymentUpdatePending?: boolean;
  /** Receipt PDF of a paid item. */
  receiptHref?: string;
  /** Paid in the last minutes (after a Pix): "Pagamento recebido". */
  justPaid?: boolean;
  /** Overdue item: original amount and the policy rates, for "original + multa + juros = hoje". */
  lateCharges?: { original_cents: number; fee_bps?: number; interest_bps?: number };
};

const percent = (bps: number) => `${(bps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;

const PILL: Record<PayCardProps["state"], [string, string]> = {
  open: ["A vencer", "is-info"], late: ["Em atraso", "is-bad"], paid: ["Paga", "is-good"], agreement: ["No acordo", ""], cancelled: ["Cancelada", ""],
};

/** One payable item: amount, due date, status and the ways to pay it (boleto, digitable line, Pix). */
export function PayCard({ id, title, subtitle, due_on, amount_cents, state, lateDays, boleto_url, digitable_line, has_boleto_charge, pix, pixExpiresAt, paidText, highlight, today, pixFor, saleId, proofPending, proofHref, paymentUpdatePending, receiptHref, justPaid, lateCharges }: PayCardProps) {
  const daysLeft = today && state === "open" ? Math.round((Date.parse(`${due_on}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000) : null;
  const [pill, tone] = PILL[state];
  const payable = state === "open" || state === "late";
  const paymentsPaused = Boolean(proofPending || paymentUpdatePending);
  const canPay = payable && !paymentsPaused;
  const boleto = boleto_url?.startsWith("https://") ? boleto_url : null;
  // pix is only passed for the entry (null while the store has not generated it yet).
  const isPix = pix !== undefined;
  const cardLink = entryCardLink(pix);
  // Pix for installments only while the bank integration is configured (otherwise the button could only fail).
  pixFor = pixFor && !has_boleto_charge && !boleto && !digitable_line && getBankConfig() ? pixFor : undefined;
  const fee = lateCharges && lateCharges.fee_bps !== undefined ? Math.round(lateCharges.original_cents * lateCharges.fee_bps / 10_000) : null;
  const interest = lateCharges && fee !== null && fee <= amount_cents - lateCharges.original_cents ? amount_cents - lateCharges.original_cents - fee : null;
  const copyItem = `${title}${subtitle ? ` · ${subtitle}` : ""} · ${money(amount_cents)}`;
  // Pix is the main way to pay when available; the boleto stays one tap away.
  const boletoOptions = boleto || digitable_line ? <>
    <div className="capp-pay-actions">
      {digitable_line && <CopyButton value={digitable_line} label="Copiar código do boleto" className="capp-button" remember={copyItem} />}
      {boleto && <a className={`capp-button ${digitable_line ? "is-secondary" : ""}`} href={boleto} target="_blank" rel="noreferrer"><ExternalLink size={16} aria-hidden /> Abrir boleto (2ª via)</a>}
    </div>
    {digitable_line && barcodeFromLine(digitable_line) && <details className="capp-barcode-box"><summary className="disclosure-button">Código de barras (lotérica)</summary><BoletoBarcode line={digitable_line} /></details>}
    <ShareBoleto title={`${title} · ${money(amount_cents)}`} line={digitable_line} url={boleto} />
    <p className="capp-pay-hint"><QrCode size={13} /> Pague no app do banco, internet banking ou lotérica — inclusive antes do vencimento.</p>
  </> : null;
  return <article id={id} className={`capp-pay is-${state}${id ? " capp-finance-anchor" : ""}${highlight || justPaid ? " is-highlight" : ""}`}>
    <div className="capp-pay-top">
      <div className="capp-pay-title"><strong>{title}</strong>{subtitle && <small>{subtitle}</small>}</div>
      <span className={`capp-pill ${payable && paymentsPaused ? "is-info" : tone}`}>{payable && proofPending ? "Em conferência" : payable && paymentUpdatePending ? "Em atualização" : state === "late" && lateDays ? `${lateDays} dia${lateDays === 1 ? "" : "s"} em atraso` : pill}</span>
    </div>
    <div className="capp-pay-amount">
      <strong className="sensitive-value">{money(amount_cents)}</strong>
      <span>{isPix ? "Entrada da compra" : state === "late" ? `Venceu em ${dayLong(due_on)}` : !payable ? `Vencimento ${dayLong(due_on)}` : daysLeft === 0 ? "Vence hoje" : daysLeft === 1 ? "Vence amanhã" : daysLeft !== null && daysLeft <= 10 ? `Vence em ${daysLeft} dias` : `Vence ${dayLong(due_on)}`}</span>
    </div>
    {proofPending && payable && <>
      <p className="capp-pay-note" role="status"><FileSearch size={16} aria-hidden /> Seu comprovante está em análise. Aguarde a resposta antes de pagar novamente.</p>
      {proofHref && <a className="capp-button is-secondary" href={proofHref}>Acompanhar conferência</a>}
    </>}
    {paymentUpdatePending && !proofPending && payable && <p className="capp-pay-note" role="status">Estamos atualizando a cobrança. Aguarde antes de tentar pagar novamente.</p>}
    {state === "paid" && <p className="capp-pay-note is-good"><CheckCircle2 size={15} aria-hidden /> {justPaid ? "Pagamento recebido" : paidText ?? "Pagamento confirmado"}</p>}
    {state === "paid" && receiptHref && <div className="capp-pay-actions"><a className="capp-button is-secondary" href={receiptHref}><Receipt size={16} aria-hidden /> Baixar recibo</a></div>}
    {canPay && !isPix && pixFor && <InstallmentPix saleId={pixFor.saleId} number={pixFor.number} agreement={pixFor.agreement} primary item={copyItem} />}
    {canPay && (cardLink ? <><a className="capp-button" href={cardLink} target="_blank" rel="noreferrer">Pagar entrada com cartão</a><p className="capp-pay-hint">Informe os dados do cartão somente na página oficial do Asaas.</p></> : isPix
      ? pix && pixExpiresAt ? <PixCode copyPaste={pix} expiresAt={pixExpiresAt} item={copyItem} poll />
        : pix ? <><div className="capp-pay-actions"><CopyButton value={pix} label="Copiar Pix copia e cola" className="capp-button" remember={copyItem} /></div><p className="capp-pay-hint">No app do banco, abra Pix e cole o código.</p><details className="capp-details"><summary className="disclosure-button">Mostrar QR code para outro aparelho</summary><PixQr value={pix} /></details><PixPoll /></>
        : <p className="capp-pay-note"><Clock3 size={15} aria-hidden /> A entrada está pendente e o código está indisponível. Se o código anterior expirou, peça orientação à loja ou ao Atendimento.</p>
      : !boletoOptions ? pixFor ? null : <p className="capp-pay-note"><Clock3 size={15} aria-hidden /> <span>{has_boleto_charge ? "O boleto ainda não está disponível para abrir. Peça uma segunda via." : "Ainda não há cobrança disponível para esta parcela."}{saleId && !has_boleto_charge && <> <a className="table-link action-control" href={supportHref("duvida", saleId, title)}>Consultar no Atendimento</a></>}</span></p>
        : pixFor ? <details className="capp-pay-more"><summary className="disclosure-button">Outras formas de pagar: boleto</summary>{boletoOptions}</details> : boletoOptions)}
    {canPay && saleId && !isPix && !boleto && (has_boleto_charge || digitable_line) && <a className="capp-button is-secondary" href={supportHref("segunda_via", saleId, title)}>Pedir segunda via do boleto</a>}
    {lateCharges && amount_cents > lateCharges.original_cents && <details className="capp-details">
      <summary className="disclosure-button">Entender o valor de hoje</summary>
      <dl className="capp-finance-breakdown">
        <div><dt>Valor original</dt><dd className="sensitive-value">{money(lateCharges.original_cents)}</dd></div>
        {fee !== null && interest !== null ? <>
          <div><dt>Multa ({percent(lateCharges.fee_bps!)})</dt><dd className="sensitive-value">{money(fee)}</dd></div>
          <div><dt>Juros de atraso{lateCharges.interest_bps !== undefined ? ` (${percent(lateCharges.interest_bps)} ao mês)` : ""}</dt><dd className="sensitive-value">{money(interest)}</dd></div>
        </> : <div><dt>Multa e juros</dt><dd className="sensitive-value">{money(amount_cents - lateCharges.original_cents)}</dd></div>}
        <div><dt>Total para hoje</dt><dd className="sensitive-value">{money(amount_cents)}</dd></div>
      </dl>
    </details>}
    {canPay && saleId && <p className="capp-pay-hint"><a className="table-link action-control" href={supportHref("comprovante", saleId, title)}>Já paguei. Enviar comprovante</a></p>}
  </article>;
}
