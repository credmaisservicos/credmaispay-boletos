import type { Metadata } from "next";
import Image from "next/image";
import { connection } from "next/server";
import { ExternalLink, ShieldCheck } from "lucide-react";
import "@/styles/cliente-home.css";
import { CopyButton } from "@/components/copy-button";
import { BundlePix } from "@/app/cliente/(app)/bundle-pix";
import { InstallmentPix } from "@/app/cliente/(app)/installment-pix";
import { getBankConfig } from "@/lib/bank/credmaispay";
import { customerRpc } from "@/lib/customer/session";
import { formatCents, formatDay } from "@/lib/ui/labels";

export const metadata: Metadata = { title: "Pagar parcela · CredMaisPay", robots: { index: false, follow: false } };

type Item = { number: number; due_on: string; amount_cents: number; updated_cents: number; boleto_url: string | null; digitable_line: string | null };
type PayLink = {
  customer_first_name: string; protocol: string; description: string | null; store_name: string; today: string;
  late_fee_bps: number; late_interest_monthly_bps: number; support_phone: string | null; support_email: string | null;
  installments: (Item & { has_boleto_charge: boolean })[]; agreement_installments: (Item & { is_entry: boolean })[];
  open_cents: number; overdue_count: number;
};

const percent = (bps: number) => `${(bps / 100).toFixed(2).replace(".", ",")}%`;

/** Boleto and digitable line of an item, when CredMaisPay registered them. */
function BoletoActions({ boleto, line }: { boleto: string | null; line: string | null }) {
  if (!boleto && !line) return null;
  return <div className="capp-pay-actions">
    {line && <CopyButton value={line} label="Copiar código do boleto" className="capp-button is-secondary" fallback />}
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
  const data = /^[A-Za-z0-9_-]{43}$/.test(token) ? await customerRpc<PayLink>("pay_link_view", { p_token: token }) : null;
  const pix = Boolean(getBankConfig());

  if (!data) return <main className="portal-page">
    <section className="portal-card"><Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} className="portal-logo" priority />
      <h1>Link indisponível</h1><p>Este link de pagamento expirou ou não existe. Entre no app do cliente com o seu CPF para ver e pagar as suas parcelas.</p>
      <div className="inline-actions"><a className="button-primary" href="/cliente">Abrir o app do cliente</a></div></section>
  </main>;

  const overdue = data.installments.filter((item) => item.due_on < data.today);
  return <main className="portal-page">
    <section className="portal-card">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} className="portal-logo" priority />
      <p className="eyebrow">Pagamento · protocolo {data.protocol}</p>
      <h1>Olá, {data.customer_first_name}</h1>
      <p>Compra em <strong>{data.store_name}</strong>{data.description ? ` · ${data.description}` : ""}. Pague por Pix, sem login.</p>
      <div className="portal-summary">
        <div><small>Em aberto hoje</small><strong>{formatCents(data.open_cents)}</strong></div>
        <div><small>Vencidas</small><strong>{data.overdue_count}</strong></div>
      </div>
      {data.overdue_count > 0 && <p className="form-error" role="alert">Após o vencimento incidem multa de {percent(data.late_fee_bps)} e juros de {percent(data.late_interest_monthly_bps)} ao mês; o valor de hoje aparece em cada parcela.</p>}
      {!pix && <p className="status-explainer">O Pix está indisponível agora. Use o boleto, se houver, ou fale com a CredMaisPay.</p>}
    </section>

    {pix && overdue.length >= 2 && <section className="portal-card">
      <h2>Pagar vencidas juntas</h2>
      <p>Um só Pix para as parcelas em atraso que você escolher.</p>
      <BundlePix endpoint={`/pagar/${token}/pix-lote`} poll={false} items={overdue.map((item) => ({ number: item.number, label: `Parcela ${item.number}`, detail: `Venceu ${formatDay(item.due_on)} · ${formatCents(item.updated_cents)} hoje` }))} />
    </section>}

    {data.installments.length > 0 && <section className="portal-card">
      <h2>Parcelas em aberto</h2>
      <ul className="portal-installments">{data.installments.map((item) => {
        const late = item.due_on < data.today;
        return <li key={item.number} className={late ? "is-late" : ""}>
          <div className="portal-installment-head"><strong>Parcela {item.number}</strong><span className={`status-pill ${late ? "status-declined" : "status-pending"}`}>{late ? "Vencida" : "A vencer"}</span></div>
          <p>Vencimento {formatDay(item.due_on)} · {formatCents(item.amount_cents)}{late ? <> · <strong>hoje {formatCents(item.updated_cents)}</strong></> : null}</p>
          {pix && !item.has_boleto_charge && <InstallmentPix endpoint={`/pagar/${token}/pix`} number={item.number} primary={!item.boleto_url && !item.digitable_line} item={`Parcela ${item.number} · ${data.protocol}`} poll={false} />}
          <BoletoActions boleto={item.boleto_url} line={item.digitable_line} />
        </li>;
      })}</ul>
    </section>}

    {data.agreement_installments.length > 0 && <section className="portal-card">
      <h2>Acordo de renegociação</h2>
      <ul className="portal-installments">{data.agreement_installments.map((item) => {
        const late = item.due_on < data.today;
        const label = item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`;
        return <li key={`a-${item.number}`} className={late ? "is-late" : ""}>
          <div className="portal-installment-head"><strong>{label}</strong><span className={`status-pill ${late ? "status-declined" : "status-pending"}`}>{late ? "Vencida" : "A vencer"}</span></div>
          <p>Vencimento {formatDay(item.due_on)} · {formatCents(item.amount_cents)}{late ? <> · <strong>hoje {formatCents(item.updated_cents)}</strong></> : null}</p>
          {pix && <InstallmentPix endpoint={`/pagar/${token}/pix`} number={item.number} agreement primary={!item.boleto_url && !item.digitable_line} item={`${label} · ${data.protocol}`} poll={false} />}
          <BoletoActions boleto={item.boleto_url} line={item.digitable_line} />
        </li>;
      })}</ul>
    </section>}

    <section className="portal-card portal-contact">
      <h2>Dúvidas sobre pagamento</h2>
      <p>O Pix é da <strong>CredMaisPay</strong>, que administra o crediário. A baixa é automática.</p>
      {(data.support_phone || data.support_email) && <p>Atendimento: {[data.support_phone, data.support_email].filter(Boolean).join(" · ")}</p>}
      <p>Quer ver todas as compras ou pedir um acordo? <a className="table-link" href="/cliente">Abra o app do cliente</a>.</p>
      <p className="privacy-note"><ShieldCheck size={14} /> Link pessoal, válido por 7 dias. Não compartilhe. <a href="/termos">Termos de uso</a> · <a href="/privacidade">Privacidade</a></p>
    </section>
  </main>;
}
