import "./aceite.css";
import type { ReactNode } from "react";
import { AlarmClock, CalendarDays, CalendarPlus, Clock3, Layers, ReceiptText } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { PixQr } from "@/components/billing/pix-qr";
import { PixCode } from "./pix-code";
import { PixPoll } from "./pix-poll";
import { dayLong, money } from "./format";
import { entryCardLink, entryIssueMessage } from "@/lib/billing/entry-payment";
import { formatInstallmentBreakdown } from "@/lib/billing/payment-terms";
import { formatDateTime } from "@/lib/ui/labels";

export type ContractFacts = {
  saleCents: number; entryCents: number; count: number; totalInstallmentsCents: number; installmentCents?: number;
  cashPriceCents?: number | null;
  firstDue: string | null; lastDue: string | null; frequency: string | null; feeBps?: number; interestBps?: number;
};
const percent = (bps: number) => `${(bps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;

/** Plain-language summary of what the customer is accepting: amount, installments, due dates, late charges. */
export function ContractBrief({ facts, accepted = false }: { facts: ContractFacts; accepted?: boolean }) {
  const standardSchedule = !facts.installmentCents || facts.installmentCents === Math.ceil(facts.totalInstallmentsCents / facts.count);
  const extra = Math.max(0, facts.totalInstallmentsCents - (facts.saleCents - facts.entryCents));
  return <section className="acc-brief" aria-labelledby="acc-brief-title">
    {/* Dark card: what is being accepted at a glance (installments, entry, total); the details follow as icon rows. */}
    <div className="acc-hero">
      {!accepted && <span className="acc-status"><i aria-hidden />Aguardando seu aceite</span>}
      <h3 id="acc-brief-title">{accepted ? "Resumo do contrato" : "O que você está aceitando"}</h3>
      <p className="acc-headline">
        <strong className="sensitive-value">{standardSchedule ? formatInstallmentBreakdown(facts.count, facts.totalInstallmentsCents, money) : `${facts.count} parcelas`}</strong>
        <span>{facts.entryCents > 0 ? <>mais entrada de <span className="sensitive-value">{money(facts.entryCents)}</span>.</> : "Sem entrada."}</span>
      </p>
      <dl className="acc-kpis">
        <div><dt>Entrada</dt><dd className="sensitive-value">{facts.entryCents > 0 ? money(facts.entryCents) : "Sem entrada"}</dd></div>
        <div><dt>Total a pagar</dt><dd className="sensitive-value">{money(facts.entryCents + facts.totalInstallmentsCents)}</dd></div>
      </dl>
    </div>
    <dl className="acc-facts">
      <div><span className="acc-icon is-blue" aria-hidden><Layers size={18} /></span><dt>Parcelas{facts.frequency ? ` (${facts.frequency.toLocaleLowerCase("pt-BR")})` : ""}</dt><dd><span className="sensitive-value">{money(facts.totalInstallmentsCents)}</span> em {facts.count}</dd></div>
      {facts.firstDue && <div><span className="acc-icon is-violet" aria-hidden><CalendarDays size={18} /></span><dt>Vencimentos</dt><dd>{dayLong(facts.firstDue)}{facts.lastDue && facts.count > 1 ? ` até ${dayLong(facts.lastDue)}` : ""}</dd></div>}
      {facts.feeBps !== undefined && <div><span className="acc-icon is-orange" aria-hidden><AlarmClock size={18} /></span><dt>Se atrasar</dt><dd>multa de {percent(facts.feeBps)} + juros de {percent(facts.interestBps ?? 0)} ao mês</dd></div>}
    </dl>
    {/* Price composition stays one tap away: visible before the acceptance, out of the main reading path. */}
    <details className="acc-more">
      <summary>Como chegamos a esse valor</summary>
      <dl className="acc-facts">
        {facts.cashPriceCents != null && <>
          <div><dt>Preço à vista</dt><dd className="sensitive-value">{money(facts.cashPriceCents)}</dd></div>
          <div><dt>Comissão incluída no preço</dt><dd className="sensitive-value">{money(facts.saleCents - facts.cashPriceCents)}</dd></div>
        </>}
        <div><dt>{facts.cashPriceCents != null ? "Preço no crediário antes dos juros" : "Valor da compra"}</dt><dd className="sensitive-value">{money(facts.saleCents)}</dd></div>
        {facts.entryCents > 0 && <div><dt>Entrada</dt><dd className="sensitive-value">{money(facts.entryCents)}</dd></div>}
        {extra > 0 && <div><dt>Acréscimo do parcelamento</dt><dd className="sensitive-value">{money(extra)}</dd></div>}
      </dl>
    </details>
    <p className="acc-note">{standardSchedule ? "" : "O valor e a data de cada parcela estão no termo. "}Taxas, custo do parcelamento e pagamento antecipado estão no termo completo.</p>
  </section>;
}

export type AcceptNext = {
  /** Entry still to be paid; pix is null while the store has not generated it. */
  entry: { cents: number; pix: string | null; expiresAt?: string | null; issue?: string } | null;
  firstDue: { dueOn: string; cents: number } | null;
  carneHref: string; calendarHref?: string; reminders: ReactNode;
  /** Re-read the page until the Pix arrives (off on the public link, where each read counts as a visit). */
  poll: boolean;
};

/** Shown right after the acceptance: one next step open (entry Pix, then first due date), the rest compact. */
export function AcceptSuccess({ entry, firstDue, carneHref, calendarHref, reminders, poll }: AcceptNext) {
  const cardLink = entryCardLink(entry?.pix);
  return <section className="acc-done" aria-labelledby="acc-done-title" role="status">
    <span className="acc-badge" aria-hidden><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="23" /><path d="M15 27l7 7 15-16" /></svg><span className="acc-confetti">{Array.from({ length: 14 }, (_, index) => <i key={index} />)}</span></span>
    <div><h2 id="acc-done-title">Contrato aceito</h2><p>Sua compra está formalizada. {entry ? "Falta só a entrada." : "Veja abaixo o que vem agora."}</p></div>
    {entry && <div className="acc-step is-now">
      <h3><span className="acc-num">1</span><span>Pague a entrada de <span className="sensitive-value">{money(entry.cents)}</span>{cardLink ? " com cartão" : ""}</span></h3>
      {cardLink ? <><a className="acc-btn is-primary" href={cardLink} target="_blank" rel="noreferrer">Pagar entrada com cartão</a><p>Informe os dados do cartão somente na página oficial do Asaas.</p></> : entry.pix && entry.expiresAt ? <PixCode copyPaste={entry.pix} expiresAt={entry.expiresAt} item={`Entrada · ${money(entry.cents)}`} poll={poll} /> : entry.pix ? <div className="acc-pix">
        <PixQr value={entry.pix} />
        <CopyButton value={entry.pix} label="Copiar Pix copia e cola" className="capp-button" remember={`Entrada · ${money(entry.cents)}`} />
        <p>No mesmo celular, copie o código e cole em Pix › Pix copia e cola no app do banco. No caixa, leia o QR code.{entry.expiresAt ? ` Válido até ${formatDateTime(entry.expiresAt)}.` : ""}</p>
        <PixPoll automatic={poll} />
      </div> : <><p><Clock3 size={14} className="inline" aria-hidden /> {entryIssueMessage(entry.issue) ?? "A cobrança da entrada ainda está indisponível. Confira novamente em alguns minutos. Se continuar indisponível, fale com a loja ou com a CredCompras."}</p><PixPoll automatic={poll} issuing /></>}
    </div>}
    <div className={`acc-step${entry ? "" : " is-now"}`}>
      <h3><span className="acc-num">{entry ? 2 : 1}</span>Primeiro vencimento</h3>
      <p>{firstDue ? <><strong className="sensitive-value">{money(firstDue.cents)}</strong> em <strong>{dayLong(firstDue.dueOn)}</strong>. Avisamos antes de vencer.</> : "As datas de cada parcela estão no seu carnê."}</p>
      <div className="acc-actions">
        <a className={`acc-btn${entry ? "" : " is-primary"}`} href={carneHref}><ReceiptText size={18} aria-hidden /> Ver parcelas</a>
        {calendarHref && <a className="acc-btn" href={calendarHref}><CalendarPlus size={18} aria-hidden /> Adicionar ao calendário</a>}
      </div>
    </div>
    <div className="acc-step">
      <h3><span className="acc-num">{entry ? 3 : 2}</span>Ative os lembretes</h3>
      {reminders}
    </div>
  </section>;
}
