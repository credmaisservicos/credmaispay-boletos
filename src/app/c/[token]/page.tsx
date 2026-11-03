import type { Metadata } from "next";
import Image from "next/image";
import { connection } from "next/server";
import { CheckCircle2, ExternalLink, ShieldCheck } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { ContractAcceptForm } from "./contract-form";
import { PAYMENT_FREQUENCY_LABELS, isPaymentFrequency } from "@/lib/billing/payment-terms";
import { getPublicSupabaseConfig, serverFetch } from "@/lib/supabase/env";
import { formatCents, formatDay } from "@/lib/ui/labels";

export const metadata: Metadata = { title: "Meu carnê · CredMaisPay", robots: { index: false, follow: false } };

type PortalInstallment = { number: number; due_on: string; amount_cents: number; status: string; paid_at: string | null; boleto_url: string | null; digitable_line: string | null; updated_cents: number | null };
type PortalData = {
  customer_first_name: string; protocol: string; description: string | null; store_name: string; store_phone: string | null;
  sale_status: string; sale_amount_cents: number; entry_cents: number; entry_status: string; entry_paid_at: string | null;
  entry_pix: string | null; entry_pix_expires_at: string | null; installment_count: number; payment_frequency: string;
  late_fee_bps: number; late_interest_monthly_bps: number; beneficiary_legal_name: string; beneficiary_cnpj: string;
  support_phone: string; support_email: string; today: string; installments: PortalInstallment[];
  agreement: { total_cents: number; installment_count: number; installments: (PortalInstallment & { is_entry: boolean })[] } | null;
};

type PortalContract = { status: string; body: string; sha256: string; accepted_at: string | null; version: number };

async function portalRpc<T>(name: string, token: string): Promise<T | null> {
  const config = getPublicSupabaseConfig();
  if (!config) return null;
  const response = await serverFetch(`${config.url}/rest/v1/rpc/${name}`, {
    method: "POST",
    cache: "no-store",
    headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_token: token }),
  });
  return response.ok ? (await response.json()) as T | null : null;
}

/** Public read by token (anon key + security definer RPC). No session, no admin key. */
async function loadPortal(token: string): Promise<PortalData | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const config = getPublicSupabaseConfig();
  if (!config) return null;
  const response = await serverFetch(`${config.url}/rest/v1/rpc/portal_view`, {
    method: "POST",
    cache: "no-store",
    headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_token: token }),
  });
  if (!response.ok) return null;
  return (await response.json()) as PortalData | null;
}

const cnpj = (value: string) => value.replace(/^([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})([0-9]{2})$/, "$1.$2.$3/$4-$5");
const percent = (bps: number) => `${(bps / 100).toFixed(2).replace(".", ",")}%`;

export default async function CustomerPortalPage({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  const data = await loadPortal(token);
  const contract = data ? await portalRpc<PortalContract>("portal_contract", token) : null;

  if (!data) return <main className="portal-page">
    <section className="portal-card"><Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} className="portal-logo" priority />
      <h1>Link indisponível</h1><p>Este link expirou, foi substituído ou não existe. Peça um novo link à loja onde você comprou ou à CredMaisPay.</p></section>
  </main>;

  const agreementOpen = (data.agreement?.installments ?? []).filter((item) => item.status === "open");
  const open = [...data.installments.filter((item) => item.status !== "paid" && item.status !== "cancelled"), ...agreementOpen].sort((a, b) => a.due_on.localeCompare(b.due_on));
  const paid = data.installments.filter((item) => item.status === "paid");
  const next = open.find((item) => item.due_on >= data.today);
  const overdue = open.filter((item) => item.due_on < data.today);
  const remaining = open.reduce((sum, item) => sum + (item.updated_cents ?? item.amount_cents), 0);

  return <main className="portal-page">
    <section className="portal-card">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} className="portal-logo" priority />
      <p className="eyebrow">Meu carnê · protocolo {data.protocol}</p>
      <h1>Olá, {data.customer_first_name}</h1>
      <p>Compra em <strong>{data.store_name}</strong>{data.description ? ` · ${data.description}` : ""}. {data.installment_count} parcela(s){isPaymentFrequency(data.payment_frequency) ? ` · ${PAYMENT_FREQUENCY_LABELS[data.payment_frequency].toLocaleLowerCase("pt-BR")}` : ""}, pagas à CredMaisPay.</p>
      {data.sale_status === "cancelled" && <p className="form-error" role="alert">Esta compra foi cancelada. Não pague os boletos abaixo.</p>}
      <div className="portal-summary">
        <div><small>Em aberto</small><strong>{formatCents(remaining)}</strong></div>
        <div><small>Próximo vencimento</small><strong>{next ? formatDay(next.due_on) : "—"}</strong></div>
        <div><small>Pagas</small><strong>{paid.length} de {data.installment_count}</strong></div>
      </div>
      {overdue.length > 0 && <p className="form-error" role="alert">{overdue.length} parcela(s) vencida(s). Após o vencimento incidem multa de {percent(data.late_fee_bps)} e juros de {percent(data.late_interest_monthly_bps)} ao mês; o valor atualizado aparece em cada parcela.</p>}
    </section>

    {contract && contract.status !== "cancelled" && <section className="portal-card">
      <h2>Contrato da compra</h2>
      {contract.status === "accepted"
        ? <p className="sale-complete-note !m-0"><CheckCircle2 size={16} /> Aceito em {new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(contract.accepted_at!))}.</p>
        : <p>Leia o termo e confirme o aceite. Ele formaliza a compra no crediário.</p>}
      <details open={contract.status !== "accepted"} className="mt-2"><summary className="cursor-pointer text-[12px] font-semibold text-brand">Texto do contrato</summary>
        <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-white p-3 text-[12px] leading-relaxed">{contract.body}</pre>
      </details>
      {contract.status === "pending" && <ContractAcceptForm token={token} sha256={contract.sha256} />}
      <p className="mt-2"><a className="table-link" href={`/c/${token}/contrato`}>Baixar o contrato em PDF</a></p>
    </section>}

    {paid.length > 0 && <section className="portal-card">
      <h2>Pagamentos recebidos</h2>
      <p>Total pago: <strong>{formatCents(paid.reduce((sum, item) => sum + Number(item.amount_cents), 0))}</strong> em {paid.length} parcela(s). Obrigado!</p>
      <ul className="portal-installments">{[...paid].sort((a, b) => (b.paid_at ?? "").localeCompare(a.paid_at ?? "")).map((item) => <li key={item.number} className="is-paid"><div className="portal-installment-head"><strong>Parcela {item.number}</strong><span className="status-pill status-approved">Paga{item.paid_at ? ` em ${formatDay(item.paid_at.slice(0, 10))}` : ""}</span></div><p>{formatCents(item.amount_cents)}</p></li>)}</ul>
    </section>}

    {data.entry_cents > 0 && data.entry_status !== "not_required" && data.entry_status !== "cancelled" && <section className="portal-card">
      <h2>Entrada · {formatCents(data.entry_cents)}</h2>
      {data.entry_status === "paid"
        ? <p className="sale-complete-note !m-0"><CheckCircle2 size={16} /> Paga{data.entry_paid_at ? ` em ${formatDay(data.entry_paid_at.slice(0, 10))}` : ""}.</p>
        : data.entry_pix ? <div className="pix-box">
          <label htmlFor="portal-pix">Pix copia e cola</label>
          <textarea id="portal-pix" readOnly value={data.entry_pix} rows={3} />
          <div className="inline-actions"><CopyButton value={data.entry_pix} label="Copiar código Pix" />{data.entry_pix_expires_at && <small className="text-muted">Válido até {new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(data.entry_pix_expires_at))}</small>}</div>
        </div> : <p className="status-explainer !m-0">Pendente. Peça o Pix da entrada à loja.</p>}
    </section>}

    <section className="portal-card">
      <h2>Parcelas</h2>
      <ul className="portal-installments">{data.installments.map((item) => {
        const late = item.status !== "paid" && item.status !== "cancelled" && item.due_on < data.today;
        const boleto = item.boleto_url?.startsWith("https://") ? item.boleto_url : null;
        return <li key={item.number} className={late ? "is-late" : item.status === "paid" ? "is-paid" : ""}>
          <div className="portal-installment-head">
            <strong>Parcela {item.number}/{data.installment_count}</strong>
            <span className={`status-pill ${item.status === "paid" ? "status-approved" : item.status === "cancelled" ? "status-review" : late ? "status-declined" : "status-pending"}`}>{item.status === "paid" ? "Paga" : item.status === "cancelled" ? "Cancelada" : late ? "Vencida" : "A vencer"}</span>
          </div>
          <p>Vencimento {formatDay(item.due_on)} · {formatCents(item.amount_cents)}{late && item.updated_cents ? <> · <strong>atualizado hoje {formatCents(item.updated_cents)}</strong></> : null}{item.status === "paid" && item.paid_at ? ` · paga em ${formatDay(item.paid_at.slice(0, 10))}` : ""}</p>
          {item.status !== "paid" && item.status !== "cancelled" && (boleto || item.digitable_line
            ? <div className="inline-actions">{boleto && <a className="button-primary" href={boleto} target="_blank" rel="noreferrer"><ExternalLink size={14} /> {late ? "Abrir boleto (2ª via)" : "Abrir boleto"}</a>}{item.digitable_line && <CopyButton value={item.digitable_line} label="Copiar linha digitável" />}</div>
            : <p className="text-muted !m-0">Boleto ainda não emitido pela CredMaisPay.</p>)}
        </li>;
      })}</ul>
    </section>

    {data.agreement && <section className="portal-card">
      <h2>Acordo de renegociação · {formatCents(data.agreement.total_cents)}</h2>
      <p>Algumas parcelas foram renegociadas e substituídas por estas:</p>
      <ul className="portal-installments">{data.agreement.installments.map((item) => {
        const late = item.status === "open" && item.due_on < data.today;
        const boleto = item.boleto_url?.startsWith("https://") ? item.boleto_url : null;
        return <li key={`a-${item.number}`} className={late ? "is-late" : item.status === "paid" ? "is-paid" : ""}>
          <div className="portal-installment-head"><strong>{item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}/${data.agreement!.installment_count}`}</strong>
            <span className={`status-pill ${item.status === "paid" ? "status-approved" : item.status === "cancelled" ? "status-review" : late ? "status-declined" : "status-pending"}`}>{item.status === "paid" ? "Paga" : item.status === "cancelled" ? "Cancelada" : late ? "Vencida" : "A vencer"}</span></div>
          <p>Vencimento {formatDay(item.due_on)} · {formatCents(item.amount_cents)}{late && item.updated_cents ? <> · <strong>atualizado hoje {formatCents(item.updated_cents)}</strong></> : null}</p>
          {item.status === "open" && (boleto || item.digitable_line
            ? <div className="inline-actions">{boleto && <a className="button-primary" href={boleto} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Abrir boleto</a>}{item.digitable_line && <CopyButton value={item.digitable_line} label="Copiar linha digitável" />}</div>
            : <p className="text-muted !m-0">Boleto ainda não emitido pela CredMaisPay.</p>)}
        </li>;
      })}</ul>
    </section>}

    <section className="portal-card">
      <h2>App do cliente</h2>
      <p>Veja todas as suas compras, pagamentos e peça renegociação ou segunda via no app CredMaisPay. Entre com o seu CPF e um código enviado ao seu WhatsApp ou e-mail.</p>
      <div className="inline-actions"><a className="button-primary" href="/cliente">Abrir o app do cliente</a></div>
    </section>

    <section className="portal-card portal-contact">
      <h2>Dúvidas sobre pagamento</h2>
      <p>Os boletos são emitidos pela <strong>CredMaisPay</strong>{data.beneficiary_legal_name ? ` (${data.beneficiary_legal_name}${data.beneficiary_cnpj ? `, CNPJ ${cnpj(data.beneficiary_cnpj)}` : ""})` : ""}. Pague somente pelos boletos desta página.</p>
      {(data.support_phone || data.support_email) && <p>Atendimento: {[data.support_phone, data.support_email].filter(Boolean).join(" · ")}</p>}
      <p>Loja: {data.store_name}{data.store_phone ? ` · ${data.store_phone}` : ""}</p>
      <p className="privacy-note"><ShieldCheck size={14} /> Link pessoal. Não compartilhe. <a href="/termos">Termos de uso</a> · <a href="/privacidade">Privacidade</a></p>
    </section>
  </main>;
}
