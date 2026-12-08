import type { Metadata } from "next";
import { AutoRefresh } from "@/components/auto-refresh";
import Image from "next/image";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { CheckCircle2, ExternalLink, ShieldCheck } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { BoletoBarcode, barcodeFromLine } from "@/app/cliente/(app)/barcode";
import { ShareBoleto } from "@/app/cliente/(app)/share-boleto";
import { InstallmentPix } from "@/app/cliente/(app)/installment-pix";
import { getBankConfig } from "@/lib/bank/asaas";
import { ContractAcceptForm } from "./contract-form";
import { ContractDocument } from "@/components/contracts/contract-document";
import { entryCardLink } from "@/lib/billing/entry-payment";
import { AcceptSuccess, ContractBrief } from "@/app/cliente/(app)/contract-flow";
import { PAYMENT_FREQUENCY_LABELS, isPaymentFrequency } from "@/lib/billing/payment-terms";
import { readPublicRpc } from "@/lib/supabase/public-rpc-view";
import { ErrorNote } from "@/components/ui";
import { formatCents, formatDateTime, formatDay } from "@/lib/ui/labels";
import { CaptureForm } from "@/app/identidade/[token]/capture-form";
import { CAPTURE_TOKEN_PATTERN } from "@/lib/identity/capture";
import { contractIdentityCaptureEnabled, contractIdentityCookie } from "@/lib/identity/contract-capture";
import { contractDocumentOcrEnabled } from "@/lib/identity/contract-document-ocr";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Meu carnê · CredMaisPay", robots: { index: false, follow: false } };

type PortalInstallment = { number: number; due_on: string; amount_cents: number; status: string; paid_at: string | null; paid_amount_cents?: number | null; boleto_url: string | null; digitable_line: string | null; has_boleto_charge?: boolean; updated_cents: number | null };
type PortalData = {
  customer_first_name: string; protocol: string; description: string | null; store_name: string; store_phone: string | null;
  sale_status: string; sale_amount_cents: number; entry_cents: number; entry_status: string; entry_charge_method?: string | null; entry_paid_at: string | null;
  contract_payment_allowed?: boolean;
  payment_review_pending: boolean;
  payment_update_pending?: boolean;
  entry_pix: string | null; entry_pix_expires_at: string | null; installment_count: number; payment_frequency: string;
  late_fee_bps: number; late_interest_monthly_bps: number; beneficiary_legal_name: string; beneficiary_cnpj: string;
  support_phone: string; support_email: string; today: string; installments: PortalInstallment[];
  agreement: { total_cents: number; installment_count: number; installments: (PortalInstallment & { is_entry: boolean })[] } | null;
};

type PortalContract = { status: string; body: string; sha256: string; accepted_at: string | null; version: number; cash_price_cents?: number | null; identity_required?: boolean };

async function identityStep(token: string) {
  if (!contractIdentityCaptureEnabled()) return "unavailable";
  const challenge = (await cookies()).get(contractIdentityCookie(token))?.value;
  if (!challenge || !CAPTURE_TOKEN_PATTERN.test(challenge)) return "collect";
  const admin = createSupabaseAdminClient();
  if (!admin) return "unavailable";
  try {
    const { data, error } = await admin.rpc("contract_identity_portal_state", { p_token: token, p_identity_challenge: challenge });
    if (!error && (data === "collect" || data === "retry" || data === "pending_review" || data === "ready" || data === "closed")) return data;
  } catch { /* The identity step remains unavailable on a database outage. */ }
  return "unavailable";
}

const cnpj = (value: string) => value.replace(/^([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})([0-9]{2})$/, "$1.$2.$3/$4-$5");
const percent = (bps: number) => `${(bps / 100).toFixed(2).replace(".", ",")}%`;
const dueText = (due: string, today: string) => {
  const days = Math.round((Date.parse(`${due}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  return days === 0 ? "vence hoje" : days === 1 ? "vence amanhã" : days > 1 && days <= 10 ? `vence em ${days} dias` : null;
};

/** Ways to pay an open item from the portal: boleto, digitable line, barcode and share (like the app). */
function PayOptions({ title, amount, boleto, line, late }: { title: string; amount: number; boleto: string | null; line: string | null; late: boolean }) {
  if (!boleto && !line) return null;
  return <>
    <div className="inline-actions">{boleto && <a className="button-primary" href={boleto} target="_blank" rel="noreferrer"><ExternalLink size={14} /> {late ? "Abrir boleto (2ª via)" : "Abrir boleto"}</a>}{line && <CopyButton value={line} label="Copiar linha digitável" />}</div>
    {line && barcodeFromLine(line) && <details className="capp-barcode-box"><summary className="disclosure-button">Código de barras (lotérica)</summary><BoletoBarcode line={line} /></details>}
    <ShareBoleto title={`${title} · ${formatCents(amount)}`} line={line} url={boleto} />
  </>;
}

export default async function CustomerPortalPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams?: Promise<{ aceito?: string; entrada?: string }> }) {
  await connection();
  const { token } = await params;
  const query = await searchParams;
  const accepted = query?.aceito === "1";
  const [lookup, contractLookup] = /^[A-Za-z0-9_-]{43}$/.test(token) ? await Promise.all([
    readPublicRpc<PortalData>("portal_view", { p_token: token }),
    readPublicRpc<PortalContract>("portal_contract", { p_token: token }),
  ]) : [null, null];
  const data = lookup?.status === "ok" ? lookup.data : null;
  const contract = contractLookup?.status === "ok" ? contractLookup.data : null;
  const expired = lookup?.status === "ok" && !data
    ? await readPublicRpc<{ whatsapp: string | null }>("expired_portal_store_contact", { p_token: token })
    : null;
  const expiredNumber = expired?.status === "ok" ? expired.data?.whatsapp ?? "" : "";

  if (!data) return <main className="portal-page">
    <section className="portal-card"><Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} className="portal-logo" priority />
      {lookup?.status === "unavailable" || expired?.status === "unavailable" ? <>
        <h1>Não foi possível carregar o carnê</h1>
        <ErrorNote retry>O serviço está indisponível. Tente abrir este mesmo link novamente.</ErrorNote>
      </> : expired?.status === "ok" && expired.data ? <>
        <h1>Link de aceite expirado</h1>
        <p>Peça um novo link à loja onde fez a compra para continuar.</p>
        {/^55[0-9]{10,11}$/.test(expiredNumber) && <div className="inline-actions"><a className="button-primary" href={`https://wa.me/${expiredNumber}`} target="_blank" rel="noreferrer">Falar com a loja no WhatsApp</a></div>}
      </> : <><h1>Link indisponível</h1><p>Este link expirou, foi substituído ou não existe. Peça um novo link à loja onde você comprou ou à CredMaisPay. Você também pode entrar no app com seu CPF para consultar suas compras.</p><div className="inline-actions"><a className="button-primary" href="/cliente">Abrir o app do cliente</a></div></>}
    </section>
  </main>;

  const agreementOpen = (data.agreement?.installments ?? []).filter((item) => item.status === "open");
  const open = [...data.installments.filter((item) => item.status !== "paid" && item.status !== "cancelled"), ...agreementOpen].sort((a, b) => a.due_on.localeCompare(b.due_on));
  const paid = data.installments.filter((item) => item.status === "paid");
  const agreementPaid = (data.agreement?.installments ?? []).filter((item) => item.status === "paid");
  const next = open.find((item) => item.due_on >= data.today);
  const overdue = open.filter((item) => item.due_on < data.today);
  const storeRemittancePending = data.entry_cents > 0 && data.entry_status === "pending" && data.entry_charge_method === "store_pix";
  const pendingEntry = data.entry_status === "pending" && !storeRemittancePending ? data.entry_cents : 0;
  const remaining = open.reduce((sum, item) => sum + (item.updated_cents ?? item.amount_cents), pendingEntry);
  const paymentReviewPending = data.payment_review_pending === true;
  const paymentUpdatePending = data.payment_update_pending === true;
  const paymentsPaused = paymentReviewPending || paymentUpdatePending;
  const contractAllowsPayments = data.contract_payment_allowed === true;
  const canPay = contractAllowsPayments && data.sale_status === "active";
  // Pix for installments only while the bank integration is configured and the sale is payable.
  const pix = Boolean(getBankConfig()) && canPay;
  // Right after the acceptance (?aceito=1): success screen with the entry Pix as the single next step.
  const justAccepted = accepted && canPay && contract?.status === "accepted";
  const entryPending = data.entry_cents > 0 && data.entry_status === "pending" && !storeRemittancePending;
  const cardLink = entryCardLink(data.entry_pix);
  // eslint-disable-next-line react-hooks/purity -- This dynamic portal must compare Pix expiry using the current request time.
  const readAt = Date.now();
  const expiredPix = Boolean(!cardLink && data.entry_pix && data.entry_pix_expires_at && Date.parse(data.entry_pix_expires_at) <= readAt);
  // No installment can be paid yet: one notice instead of the same sentence on every row.
  const waitingCharges = canPay && !paymentsPaused && data.installments.some((item) => item.status !== "paid" && item.status !== "cancelled")
    && data.installments.every((item) => item.status === "paid" || item.status === "cancelled" || (!item.boleto_url?.startsWith("https://") && !item.digitable_line && (!pix || item.has_boleto_charge)));
  const dueDates = data.installments.map((item) => item.due_on).sort();
  const contractPending = contract?.status === "pending" && data.sale_status === "active";
  const identity = contractPending && contract?.identity_required ? await identityStep(token) : null;

  return <main className="portal-page">
    <section className="portal-card portal-hero">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} className="portal-logo" priority />
      <h1>{contractPending ? "Contrato da compra" : "Carnê da compra"}</h1>
      <p className="form-microcopy">Protocolo {data.protocol}</p>
      <p>Compra em <strong>{data.store_name}</strong>{data.description ? ` · ${data.description}` : ""}. {data.installment_count} parcela(s){isPaymentFrequency(data.payment_frequency) ? ` · ${PAYMENT_FREQUENCY_LABELS[data.payment_frequency].toLocaleLowerCase("pt-BR")}` : ""}, pagas à CredMaisPay.</p>
      {data.sale_status === "cancelled" && <p className="form-error" role="alert">Esta compra foi cancelada. Não pague os boletos abaixo.</p>}
      {paymentReviewPending && <p className="status-explainer" role="status">Comprovante em verificação. Os pagamentos estão pausados até a loja concluir a conferência.</p>}
      {paymentUpdatePending && <p className="status-explainer" role="status">Estamos atualizando suas cobranças. Aguarde alguns minutos antes de tentar pagar novamente.</p>}
      {contractPending && <>
        <p className="status-explainer">{contract?.identity_required ? "São dois passos: confirmar sua identidade e aceitar o contrato." : "Confira os valores, leia o termo e aceite o contrato."} Depois, este mesmo link mostra as parcelas.</p>
        <div className="inline-actions"><a href="#contrato" className="button-primary">{identity === "collect" || identity === "retry" ? "Confirmar identidade" : identity === null || identity === "ready" ? "Revisar e aceitar contrato" : "Revisar contrato"}</a></div>
      </>}
      {!canPay && data.sale_status === "active" && !contractPending && <p className="status-explainer" role="status">Aguarde a confirmação do contrato para liberar os pagamentos desta compra.</p>}
      {canPay && !paymentsPaused && !justAccepted && <div className="inline-actions">
        {entryPending ? <a className="button-primary" href="#entrada">{data.entry_pix && !expiredPix ? "Ver pagamento da entrada" : "Ver situação da entrada"}</a>
          : open.length > 0 && <a className="button-primary" href={data.agreement && !data.installments.some((item) => item.status !== "paid" && item.status !== "cancelled") ? "#acordo" : "#parcelas"}>Ver parcelas</a>}
      </div>}
      {!contractPending && <><div className="portal-summary">
        <div><small>Em aberto</small><strong>{formatCents(remaining)}</strong></div>
        <div><small>Próximo vencimento</small><strong>{next ? formatDay(next.due_on) : "—"}</strong></div>
        <div><small>{data.agreement ? "Pagas da compra original" : "Parcelas pagas"}</small><strong>{paid.length} de {data.installment_count}</strong></div>
        {data.agreement && <div><small>Pagas do acordo</small><strong>{agreementPaid.length} de {data.agreement.installment_count}</strong></div>}
      </div>
      <div className="portal-progress" role="progressbar" aria-label="Parcelas pagas" aria-valuenow={paid.length} aria-valuemin={0} aria-valuemax={data.installment_count}><i style={{ width: `${data.installment_count ? paid.length / data.installment_count * 100 : 0}%` }} /></div>
      {overdue.length > 0 && <p className="form-error" role="alert">{overdue.length} parcela(s) vencida(s). Após o vencimento incidem multa de {percent(data.late_fee_bps)} e juros de {percent(data.late_interest_monthly_bps)} ao mês; o valor atualizado aparece em cada parcela.</p>}</>}
    </section>

    {justAccepted && <AcceptSuccess entry={entryPending && !paymentsPaused && !expiredPix ? { cents: data.entry_cents, pix: data.entry_pix, expiresAt: data.entry_pix_expires_at, issue: query?.entrada } : null}
      firstDue={next ? { dueOn: next.due_on, cents: next.amount_cents } : null} carneHref="#parcelas" poll={false}
      reminders={<><p>Entre no app com seu CPF para receber lembretes antes de cada vencimento.</p><a className="acc-btn" href="/cliente">Abrir o app do cliente</a></>} />}

    {contractLookup?.status === "unavailable" && <section className="portal-card" id="contrato">
      <h2>Termo de aceite da compra</h2>
      <ErrorNote retry>Não foi possível carregar o contrato agora.</ErrorNote>
    </section>}

    {contract && contract.status !== "cancelled" && <section className="portal-card" id="contrato" tabIndex={-1}>
      <h2>{contract.status === "accepted" ? "Contrato assinado" : "Termo de aceite da compra"}</h2>
      {contract.status === "accepted"
        ? contract.accepted_at && <p className="sale-complete-note !m-0"><CheckCircle2 size={16} aria-hidden /> Aceito em {formatDateTime(contract.accepted_at)}{Number.isInteger(contract.version) && ` · Versão ${contract.version}`}.</p>
        : <p>Confira os valores, leia o termo completo e confirme seu aceite. Este documento formaliza a compra e o crédito.</p>}
      {contract.status === "pending" && <ContractBrief facts={{
        cashPriceCents: contract.cash_price_cents,
        saleCents: data.sale_amount_cents, entryCents: data.entry_cents, count: data.installment_count, totalInstallmentsCents: data.installments.reduce((sum, item) => sum + item.amount_cents, 0),
        installmentCents: Math.max(0, ...data.installments.map((item) => item.amount_cents)),
        firstDue: dueDates[0] ?? null, lastDue: dueDates.at(-1) ?? null, frequency: isPaymentFrequency(data.payment_frequency) ? PAYMENT_FREQUENCY_LABELS[data.payment_frequency] : null,
        feeBps: data.late_fee_bps, interestBps: data.late_interest_monthly_bps,
      }} />}
      <ContractDocument body={contract.body} pdfHref={`/c/${token}/contrato`} accepted={contract.status === "accepted"} />
      {identity === "collect" || identity === "retry" ? <>
        <h3>Confirme sua identidade</h3>
        {identity === "retry" && <p className="info-banner" role="status">Precisamos de novas fotos do documento e do rosto. Envie a captura para continuar.</p>}
        <CaptureForm token={token} contract={{ sha256: contract.sha256, documentOcr: contractDocumentOcrEnabled() }} />
      </> : <>
        {identity === "pending_review" && <>
          <p className="info-banner" role="status">Recebemos seu documento e suas selfies. Estamos conferindo, normalmente em menos de um minuto, e a assinatura aparece aqui sozinha. Se for preciso um analista, volte a este link neste navegador em até 72 horas.</p>
          {/* The automatic check usually finishes within a minute: refresh for a few minutes, then stop. */}
          <AutoRefresh seconds={8} forSeconds={240} />
        </>}
        {identity === "unavailable" && <ErrorNote retry>A conferência de identidade está indisponível. Tente novamente ou fale com a loja onde fez a compra.</ErrorNote>}
        {identity === "closed" && <p className="form-error" role="status">Este link parou de aceitar capturas. Peça um novo link à loja onde comprou.</p>}
        {contractPending && (identity === null || identity === "ready") && <ContractAcceptForm token={token} sha256={contract.sha256} />}
      </>}
    </section>}

    {!contractPending && data.entry_cents > 0 && data.entry_status !== "not_required" && data.entry_status !== "cancelled" && !(justAccepted && entryPending && !paymentsPaused && !expiredPix) && <section className="portal-card" id="entrada">
      <h2>Entrada · {formatCents(data.entry_cents)}</h2>
      {data.entry_status === "paid"
        ? <p className="sale-complete-note !m-0"><CheckCircle2 size={16} /> Paga{data.entry_paid_at ? ` em ${formatDay(data.entry_paid_at.slice(0, 10))}` : ""}.</p>
        : storeRemittancePending ? <p className="status-explainer !m-0">Entrada recebida pela loja. N&atilde;o pague novamente; o repasse &agrave; CredMaisPay est&aacute; pendente.</p>
        : !canPay ? <p className="status-explainer !m-0">{contract?.status === "pending" ? "Aceite o contrato acima para liberar o pagamento da entrada." : "Aguarde a confirmação do contrato para liberar o pagamento."}</p>
        : paymentReviewPending ? <p className="status-explainer !m-0">A entrada continua pendente enquanto o comprovante é conferido.</p>
        : paymentUpdatePending ? <p className="status-explainer !m-0">A entrada continua pendente enquanto atualizamos as cobranças.</p>
        : expiredPix ? <ErrorNote retry>O código Pix da entrada venceu. Atualize a cobrança ou peça à loja um código vigente.</ErrorNote>
        : cardLink ? <><a className="acc-btn is-primary" href={cardLink} target="_blank" rel="noreferrer">Pagar entrada com cartão</a><p>Informe os dados do cartão somente na página oficial do Asaas.</p></> : data.entry_pix ? <div className="pix-box">
          <label htmlFor="portal-pix">Pix copia e cola</label>
          <textarea id="portal-pix" readOnly value={data.entry_pix} rows={3} />
          <div className="inline-actions"><CopyButton value={data.entry_pix} label="Copiar código Pix" />{data.entry_pix_expires_at && <small className="text-muted">Válido até {formatDateTime(data.entry_pix_expires_at)}</small>}</div>
        </div> : <p className="status-explainer !m-0">Pendente. Peça à loja a forma de pagamento da entrada.</p>}
    </section>}

    {/* Before the acceptance the summary and the term already show the values and dates: the page keeps one task. */}
    {!contractPending && <section className="portal-card" id="parcelas">
      <h2>Parcelas</h2>
      {waitingCharges && <p className="status-explainer">O boleto e o Pix das parcelas ainda não estão disponíveis. Volte a este link mais tarde ou fale com a CredMaisPay antes do vencimento.</p>}
      <ul className="portal-installments">{data.installments.map((item) => {
        const payable = item.status !== "paid" && item.status !== "cancelled";
        const late = payable && item.due_on < data.today;
        const boleto = item.boleto_url?.startsWith("https://") ? item.boleto_url : null;
        return <li key={item.number} className={late ? "is-late" : item.status === "paid" ? "is-paid" : ""}>
          <div className="portal-installment-head">
            <strong>Parcela {item.number}/{data.installment_count}</strong>
            <span className={`status-pill ${item.status === "paid" ? "status-approved" : item.status === "cancelled" ? "status-review" : late ? "status-declined" : "status-pending"}`}>{item.status === "paid" ? "Paga" : item.status === "cancelled" ? "Cancelada" : late ? "Vencida" : "A vencer"}</span>
          </div>
          <p>Vencimento {formatDay(item.due_on)}{payable && dueText(item.due_on, data.today) ? <> · <strong>{dueText(item.due_on, data.today)}</strong></> : null} · {formatCents(item.amount_cents)}{late && item.updated_cents ? <> · <strong>atualizado hoje {formatCents(item.updated_cents)}</strong></> : null}{item.status === "paid" && item.paid_at ? ` · paga em ${formatDay(item.paid_at.slice(0, 10))}` : ""}</p>
          {payable && canPay && !paymentsPaused && pix && !item.has_boleto_charge && <InstallmentPix endpoint={`/c/${token}/pix`} number={item.number} primary={!boleto && !item.digitable_line} item={`Parcela ${item.number}/${data.installment_count} · ${data.protocol}`} poll={false} />}
          {payable && paymentsPaused ? <p className="status-explainer !m-0">{paymentReviewPending ? "Pagamento pausado durante a conferência do comprovante." : "Pagamento pausado enquanto atualizamos as cobranças."}</p> : payable && canPay && (boleto || item.digitable_line
            ? <PayOptions title={`Parcela ${item.number}/${data.installment_count}`} amount={late && item.updated_cents ? item.updated_cents : item.amount_cents} boleto={boleto} line={item.digitable_line} late={late} />
            : (pix && !item.has_boleto_charge) || waitingCharges ? null : <p className="text-muted !m-0">O pagamento ainda não está disponível aqui. Fale com a CredMaisPay.</p>)}
        </li>;
      })}</ul>
    </section>}

    {data.agreement && <section className="portal-card" id="acordo">
      <h2>Acordo de renegociação · {formatCents(data.agreement.total_cents)}</h2>
      <p>Algumas parcelas foram renegociadas e substituídas por estas:</p>
      <p>Pago no acordo: <strong>{formatCents(agreementPaid.reduce((sum, item) => sum + Number(item.paid_amount_cents ?? item.amount_cents), 0))}</strong> em {agreementPaid.length} de {data.agreement.installment_count} pagamento(s).</p>
      <ul className="portal-installments">{data.agreement.installments.map((item) => {
        const late = item.status === "open" && item.due_on < data.today;
        const boleto = item.boleto_url?.startsWith("https://") ? item.boleto_url : null;
        return <li key={`a-${item.number}`} className={late ? "is-late" : item.status === "paid" ? "is-paid" : ""}>
          <div className="portal-installment-head"><strong>{item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}/${data.agreement!.installment_count}`}</strong>
            <span className={`status-pill ${item.status === "paid" ? "status-approved" : item.status === "cancelled" ? "status-review" : late ? "status-declined" : "status-pending"}`}>{item.status === "paid" ? "Paga" : item.status === "cancelled" ? "Cancelada" : late ? "Vencida" : "A vencer"}</span></div>
          <p>Vencimento {formatDay(item.due_on)}{item.status === "open" && dueText(item.due_on, data.today) ? <> · <strong>{dueText(item.due_on, data.today)}</strong></> : null} · {formatCents(item.amount_cents)}{late && item.updated_cents ? <> · <strong>atualizado hoje {formatCents(item.updated_cents)}</strong></> : null}</p>
          {item.status === "open" && canPay && !paymentsPaused && pix && !boleto && !item.digitable_line && <InstallmentPix endpoint={`/c/${token}/pix`} number={item.number} agreement primary item={item.is_entry ? `Entrada do acordo · ${data.protocol}` : `Acordo ${item.number} · ${data.protocol}`} poll={false} />}
          {item.status === "open" && paymentsPaused ? <p className="status-explainer !m-0">{paymentReviewPending ? "Pagamento pausado durante a conferência do comprovante." : "Pagamento pausado enquanto atualizamos as cobranças."}</p> : item.status === "open" && canPay && (boleto || item.digitable_line
            ? <PayOptions title={item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`} amount={late && item.updated_cents ? item.updated_cents : item.amount_cents} boleto={boleto} line={item.digitable_line} late={false} />
            : pix ? null : <p className="text-muted !m-0">O pagamento ainda não está disponível aqui. Fale com a CredMaisPay.</p>)}
        </li>;
      })}</ul>
    </section>}

    {paid.length > 0 && <section className="portal-card">
      <h2>{data.agreement ? "Parcelas originais recebidas" : "Parcelas recebidas"}</h2>
      <p>Total pago: <strong>{formatCents(paid.reduce((sum, item) => sum + Number(item.paid_amount_cents ?? item.amount_cents), 0))}</strong> em {paid.length} parcela(s). Obrigado!</p>
      <ul className="portal-installments">{[...paid].sort((a, b) => (b.paid_at ?? "").localeCompare(a.paid_at ?? "")).map((item) => <li key={item.number} className="is-paid"><div className="portal-installment-head"><strong>Parcela {item.number}</strong><span className="status-pill status-approved">Paga{item.paid_at ? ` em ${formatDay(item.paid_at.slice(0, 10))}` : ""}</span></div><p>{formatCents(item.paid_amount_cents ?? item.amount_cents)}</p></li>)}</ul>
    </section>}

    {!justAccepted && !contractPending && <section className="portal-card">
      <h2>App do cliente</h2>
      <p>Veja todas as suas compras, pagamentos e peça renegociação ou segunda via no app CredMaisPay. Entre com o seu CPF e um código enviado ao seu WhatsApp ou e-mail.</p>
      <div className="inline-actions"><a className="button-primary" href="/cliente">Abrir o app do cliente</a></div>
    </section>}

    <section className="portal-card portal-contact">
      <h2>Dúvidas sobre pagamento</h2>
      <p>Os boletos são emitidos pela <strong>CredMaisPay</strong>{data.beneficiary_legal_name ? ` (${data.beneficiary_legal_name}${data.beneficiary_cnpj ? `, CNPJ ${cnpj(data.beneficiary_cnpj)}` : ""})` : ""}. Pague somente pelos boletos desta página.</p>
      {(data.support_phone || data.support_email) && <p>Atendimento: {[data.support_phone, data.support_email].filter(Boolean).join(" · ")}</p>}
      <p>Loja: {data.store_name}{data.store_phone ? ` · ${data.store_phone}` : ""}</p>
      <p className="privacy-note"><ShieldCheck size={14} /> Link pessoal. Não compartilhe. <a href="/termos">Termos de uso</a> · <a href="/privacidade">Privacidade</a></p>
    </section>
  </main>;
}
