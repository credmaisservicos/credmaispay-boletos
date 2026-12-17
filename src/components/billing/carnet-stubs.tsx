import Image from "next/image";
import { Scissors } from "lucide-react";
import { formatCalendarDate, formatCents } from "@/lib/format";
import type { CarnetInstallment } from "@/components/billing/carnet-document";
import { BoletoBarcode, barcodeFromLine } from "@/app/cliente/(app)/barcode";

const formatCpf = (cpf?: string | null) => cpf && /^\d{11}$/.test(cpf) ? cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : "";

/**
 * Payment slips of the carnet (one per installment, 4 per A4 page when printed): customer stub on
 * the left, payment part on the right, dashed cut lines. The barcode (from the digitable line) is read at the
 * lottery shop or bank; the QR code opens the bank's boleto; otherwise the slip tells where to get it.
 */
export function CarnetStubs({ installments, installmentCount, storeName, customerName, customerCpf, protocol, beneficiaryName, latePolicy, qrSvgs = {} }: {
  installments: CarnetInstallment[]; installmentCount: number; storeName: string; customerName: string; customerCpf?: string | null;
  protocol: string; beneficiaryName: string; latePolicy?: { lateFeeBps: number; lateInterestMonthlyBps: number } | null;
  qrSvgs?: Record<string, string>;
}) {
  const open = installments.filter((item) => item.status !== "cancelled");
  const late = latePolicy && (latePolicy.lateFeeBps > 0 || latePolicy.lateInterestMonthlyBps > 0)
    ? `Após o vencimento: multa de ${(latePolicy.lateFeeBps / 100).toFixed(2).replace(".", ",")}% e juros de ${(latePolicy.lateInterestMonthlyBps / 100).toFixed(2).replace(".", ",")}% ao mês.`
    : "Pague até o vencimento.";
  return <section className="carnet-stubs" aria-label="Lâminas de pagamento">
    <div className="carnet-section-heading no-print"><div><p className="eyebrow">Para imprimir</p><h2>Lâminas de pagamento</h2></div><span className="count-pill">{open.length}</span></div>
    {open.map((item) => {
      const number = `${String(item.installment_number).padStart(2, "0")}/${String(installmentCount).padStart(2, "0")}`;
      const paid = item.status === "paid";
      const qr = qrSvgs[item.id];
      return <article key={item.id} className={`carnet-stub ${paid ? "is-paid" : ""}`}>
        <div className="stub-receipt">
          <Image src="/brand/credmaispay.png" alt="CredCompras" width={120} height={40} className="stub-logo" />
          <p className="stub-caption">Recibo do cliente</p>
          <dl>
            <div><dt>Parcela</dt><dd>{number}</dd></div>
            <div><dt>Vencimento</dt><dd>{formatCalendarDate(item.due_on)}</dd></div>
            <div><dt>Valor</dt><dd className="stub-amount">{formatCents(item.amount_cents)}</dd></div>
            <div><dt>Protocolo</dt><dd>{protocol}</dd></div>
          </dl>
          <p className="stub-paid">{paid ? "PAGA" : "Pago em ___/___/_____"}</p>
        </div>
        <div className="stub-payment">
          <header>
            <Image src="/brand/credmaispay.png" alt="CredCompras" width={150} height={50} className="stub-logo" />
            <div className="stub-key"><span>Parcela</span><strong>{number}</strong></div>
            <div className="stub-key"><span>Vencimento</span><strong>{formatCalendarDate(item.due_on)}</strong></div>
            <div className="stub-key is-amount"><span>Valor</span><strong>{formatCents(item.amount_cents)}</strong></div>
          </header>
          <div className="stub-body">
            <dl>
              <div><dt>Beneficiário</dt><dd>{beneficiaryName}, administradora do crediário, por conta de {storeName}</dd></div>
              <div><dt>Pagador</dt><dd>{customerName}{customerCpf ? ` · CPF ${formatCpf(customerCpf)}` : ""}</dd></div>
              <div><dt>Linha digitável</dt>{paid ? <dd>Parcela quitada</dd>
                : item.digitable_line ? <dd className="stub-line">{item.digitable_line}</dd>
                : <dd>{qr ? "Escaneie o QR code ao lado para abrir o boleto desta parcela." : "O boleto desta parcela é enviado pela CredCompras por WhatsApp ou e-mail e fica no link do cliente."}</dd>}</div>
            </dl>
            {qr && !paid ? <div className="stub-qr" dangerouslySetInnerHTML={{ __html: qr }} aria-label="QR code do boleto" /> : null}
          </div>
          {!paid && item.digitable_line && barcodeFromLine(item.digitable_line) && <div className="stub-barcode"><BoletoBarcode line={item.digitable_line} /></div>}
          <footer>{late} Protocolo {protocol}.</footer>
        </div>
        <span className="stub-cut" aria-hidden><Scissors size={11} /></span>
      </article>;
    })}
  </section>;
}
