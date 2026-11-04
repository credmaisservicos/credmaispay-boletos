import { CheckCircle2, Clock3, ExternalLink, QrCode } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { dayLong, money } from "./format";
import { ShareBoleto } from "./share-boleto";
import { BoletoBarcode, barcodeFromLine } from "./barcode";
import { InstallmentPix } from "./installment-pix";
import { getBankConfig } from "@/lib/bank/credmaispay";

export type PayCardProps = {
  title: string;
  subtitle?: string;
  due_on: string;
  amount_cents: number;
  state: "open" | "late" | "paid" | "agreement" | "cancelled";
  lateDays?: number;
  boleto_url?: string | null;
  digitable_line?: string | null;
  pix?: string | null;
  paidText?: string;
  highlight?: boolean;
  /** Today (YYYY-MM-DD) to show "vence em X dias". */
  today?: string;
  /** Installment that can be paid by Pix in the app (charge created on demand). */
  pixFor?: { saleId: string; number: number };
  /** Purchase of this item: shows "already paid? send the proof". */
  saleId?: string;
};

const PILL: Record<PayCardProps["state"], [string, string]> = {
  open: ["A vencer", "is-info"], late: ["Em atraso", "is-bad"], paid: ["Paga", "is-good"], agreement: ["No acordo", ""], cancelled: ["Cancelada", ""],
};

/** One payable item: amount, due date, status and the ways to pay it (boleto, digitable line, Pix). */
export function PayCard({ title, subtitle, due_on, amount_cents, state, lateDays, boleto_url, digitable_line, pix, paidText, highlight, today, pixFor, saleId }: PayCardProps) {
  const daysLeft = today && state === "open" ? Math.round((Date.parse(`${due_on}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000) : null;
  const [pill, tone] = PILL[state];
  const payable = state === "open" || state === "late";
  const boleto = boleto_url?.startsWith("https://") ? boleto_url : null;
  // pix is only passed for the entry (null while the store has not generated it yet).
  const isPix = pix !== undefined;
  // Pix for installments only while the bank integration is configured (otherwise the button could only fail).
  pixFor = pixFor && getBankConfig() ? pixFor : undefined;
  return <article className={`capp-pay is-${state}${highlight ? " is-highlight" : ""}`}>
    <div className="capp-pay-top">
      <div className="capp-pay-title"><strong>{title}</strong>{subtitle && <small>{subtitle}</small>}</div>
      <span className={`capp-pill ${tone}`}>{state === "late" && lateDays ? `${lateDays} dia${lateDays === 1 ? "" : "s"} em atraso` : pill}</span>
    </div>
    <div className="capp-pay-amount">
      <strong>{money(amount_cents)}</strong>
      <span>{state === "paid" ? `Vencimento ${dayLong(due_on)}` : isPix ? "Pagamento por Pix" : daysLeft === 0 ? "Vence hoje" : daysLeft === 1 ? "Vence amanhã" : daysLeft !== null && daysLeft <= 10 ? `Vence em ${daysLeft} dias` : `Vence ${dayLong(due_on)}`}</span>
    </div>
    {state === "paid" && <p className="capp-pay-note is-good"><CheckCircle2 size={15} /> {paidText ?? "Paga"}</p>}
    {payable && !isPix && pixFor && <InstallmentPix saleId={pixFor.saleId} number={pixFor.number} primary={!boleto && !digitable_line} />}
    {payable && (isPix
      ? pix ? <><div className="capp-pay-actions"><CopyButton value={pix} label="Copiar Pix copia e cola" className="capp-button" /></div><p className="capp-pay-hint">Depois de copiar, abra o app do seu banco, entre em Pix › Pix copia e cola e cole o código.</p></>
        : <p className="capp-pay-note"><Clock3 size={15} /> O Pix da entrada é gerado pela loja na hora da compra. Se precisar, peça no Atendimento.</p>
      : boleto || digitable_line
        ? <div className="capp-pay-actions">
          {digitable_line && <CopyButton value={digitable_line} label="Copiar código do boleto" className="capp-button" />}
          {boleto && <a className={`capp-button ${digitable_line ? "is-secondary" : ""}`} href={boleto} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Abrir boleto</a>}
        </div>
        : pixFor ? null : <p className="capp-pay-note"><Clock3 size={15} /> Boleto sendo emitido pela CredMaisPay. Ele aparece aqui assim que sair.</p>)}
    {payable && !isPix && digitable_line && barcodeFromLine(digitable_line) && <details className="capp-barcode-box"><summary>Código de barras (lotérica)</summary><BoletoBarcode line={digitable_line} /></details>}
    {payable && !isPix && (boleto || digitable_line) && <ShareBoleto title={`${title} · ${money(amount_cents)}`} line={digitable_line} url={boleto} />}
    {payable && !isPix && (boleto || digitable_line) && <p className="capp-pay-hint"><QrCode size={13} /> Pague no app do banco, internet banking ou lotérica — inclusive antes do vencimento.</p>}
    {payable && saleId && <p className="capp-pay-hint"><a className="table-link" href={`/cliente/atendimento?assunto=comprovante&compra=${saleId}&item=${encodeURIComponent(title)}#novo`}>Já paguei por fora? Envie o comprovante</a></p>}
  </article>;
}
