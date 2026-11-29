"use client";

import { DataTable } from "@/components/ui/data-table";
import { useEffect, useRef, useState } from "react";
import { LineChart, RankBars, SegmentBar, Waterfall } from "@/components/charts";
import { PAYMENT_FREQUENCIES, PAYMENT_FREQUENCY_LABELS, addPaymentDays, calculateInstallmentTerms, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { formatCents, formatDay } from "@/lib/ui/labels";
import { beforeReminderDays } from "@/lib/billing/late-charges";
import { bpsText, commissionExample, installmentRows, lateExample, moneyField, monthGrid, offerOptions, parseBps, parseReminderDays, parseWholeNumber } from "@/lib/operator/settings-preview";

/**
 * Live previews: each one starts with the saved values (rendered on the server) and recalculates from the
 * form fields as they are typed, using the same helpers as the saving actions. Nothing here saves anything.
 */

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function readField(name: string) {
  const elements = document.getElementsByName(name);
  const first = document.getElementById(name) ?? elements[0];
  if (!(first instanceof HTMLInputElement || first instanceof HTMLTextAreaElement)) return undefined;
  if (first instanceof HTMLInputElement && first.type === "checkbox") {
    return elements.length > 1 ? [...elements].flatMap((item) => item instanceof HTMLInputElement && item.checked ? [item.value] : []).join(",") : first.checked ? "on" : "";
  }
  return first.value;
}

/** Current text of the named form fields (saved values until the first edit). */
function useLive<T extends Record<string, string>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const saved = useRef(initial);
  useEffect(() => {
    const sync = () => setValues(Object.fromEntries(Object.entries(saved.current).map(([name, fallback]) => [name, readField(name) ?? fallback])) as T);
    const afterReset = () => setTimeout(sync);
    queueMicrotask(sync);
    document.addEventListener("input", sync);
    document.addEventListener("change", sync);
    document.addEventListener("reset", afterReset);
    return () => { document.removeEventListener("input", sync); document.removeEventListener("change", sync); document.removeEventListener("reset", afterReset); };
  }, []);
  return values;
}

const Hint = ({ invalid }: { invalid: boolean }) => <p className={`settings-live-hint${invalid ? " is-invalid" : ""}`} role="status">{invalid ? "Há um valor incompleto ou fora do limite: a prévia usa o último valor salvo nele." : "Prévia ao vivo: muda enquanto você digita. Nada é salvo até você confirmar."}</p>;

const percentOr = (text: string, fallback: string) => parseBps(text) ?? parseBps(fallback) ?? 0;

export function RatesPreview({ initial }: { initial: Record<PaymentFrequency, string> }) {
  const v = useLive({ monthly_percent: initial.monthly, weekly_percent: initial.weekly, fortnightly_percent: initial.fortnightly });
  const rates: Record<PaymentFrequency, number> = { monthly: percentOr(v.monthly_percent, initial.monthly), weekly: percentOr(v.weekly_percent, initial.weekly), fortnightly: percentOr(v.fortnightly_percent, initial.fortnightly) };
  const example = { saleAmountCents: 100_000, entryCents: 0, count: 10 };
  return <section className="detail-card" aria-labelledby="rates-preview-title">
    <h2 id="rates-preview-title">Simulação com as taxas digitadas</h2>
    <Hint invalid={parseBps(v.monthly_percent) === null || parseBps(v.weekly_percent) === null || parseBps(v.fortnightly_percent) === null} />
    <p>Venda de {formatCents(example.saleAmountCents)}, sem entrada, em {example.count} parcelas. A entrada reduz só o principal; o acréscimo usa o valor integral.</p>
    <LineChart title="Parcela mensal por quantidade" caption={`Taxa mensal de ${bpsText(rates.monthly)}`} legend="Parcela" points={Array.from({ length: 12 }, (_, index) => {
      const terms = calculateInstallmentTerms({ ...example, count: index + 1, rateBps: rates.monthly });
      return { key: String(index + 1), label: `${index + 1}x`, value: terms.installmentCents, display: `${formatCents(terms.installmentCents)} · total ${formatCents(terms.totalCents)}` };
    })} />
    <DataTable caption="Simulação com as taxas digitadas" className="installment-table">
      <thead><tr><th>Frequência</th><th>Taxa</th><th>Parcela</th><th>Total</th></tr></thead>
      <tbody>{PAYMENT_FREQUENCIES.map((frequency) => {
        const terms = calculateInstallmentTerms({ ...example, rateBps: rates[frequency] });
        return <tr key={frequency}><td>{PAYMENT_FREQUENCY_LABELS[frequency]}</td><td>{bpsText(rates[frequency])}</td><td className="font-bold">{formatCents(terms.installmentCents)}</td><td>{formatCents(terms.totalCents)}</td></tr>;
      })}</tbody>
    </DataTable>
  </section>;
}

export function InstallmentsPreview({ initialMax, monthlyRateBps, segments }: { initialMax: number; monthlyRateBps: number; segments: { key: string; label: string; value: number | null }[] }) {
  const v = useLive<Record<string, string>>({ max_installments: String(initialMax), ...Object.fromEntries(segments.map((segment) => [`segment_${segment.key}`, segment.value ? String(segment.value) : ""])) });
  const max = parseWholeNumber(v.max_installments, 1, 48) ?? initialMax;
  const limits = segments.map((segment) => { const own = parseWholeNumber(v[`segment_${segment.key}`] ?? "", 1, 48); return { ...segment, limit: own ?? max, own: own !== null }; });
  return <>
    <section className="detail-card" aria-labelledby="installments-preview-title">
      <h2 id="installments-preview-title">Parcelas que a loja pode escolher</h2>
      <Hint invalid={parseWholeNumber(v.max_installments, 1, 48) === null} />
      <p className="form-microcopy">Venda de {formatCents(100_000)} sem entrada, na taxa mensal de {bpsText(monthlyRateBps)}, até o limite padrão de {max}x.</p>
      <DataTable caption="Parcelas que a loja pode escolher" className="installment-table">
        <thead><tr><th>Parcelas</th><th>Parcela</th><th>Total</th></tr></thead>
        <tbody>{installmentRows(max, monthlyRateBps).map((row) => <tr key={row.count}><td>{row.count}x</td><td className="font-bold">{formatCents(row.installmentCents)}</td><td>{formatCents(row.totalCents)}</td></tr>)}</tbody>
      </DataTable>
    </section>
    <section className="detail-card"><RankBars title="Parcelas permitidas por segmento" empty="Nenhum segmento cadastrado." rows={limits.map((item) => ({ key: item.key, label: item.own ? `${item.label} · exceção` : item.label, value: item.limit, display: `até ${item.limit}x` })).sort((a, b) => b.value - a.value)} /></section>
  </>;
}

export function ValidityPreview({ initialDays, today }: { initialDays: number; today: string }) {
  const v = useLive({ approval_valid_days: String(initialDays) });
  const parsed = parseWholeNumber(v.approval_valid_days, 1, 30);
  const days = parsed ?? initialDays;
  return <section className="detail-card" aria-labelledby="validity-title">
    <h2 id="validity-title">Uma aprovação feita hoje</h2>
    <Hint invalid={parsed === null} />
    <ol className="validity-strip" aria-hidden="true">{Array.from({ length: 31 }, (_, index) => <li key={index} className={index === 0 ? "is-start" : index === days ? "is-end" : index < days ? "is-on" : undefined}>{index}</li>)}</ol>
    <div className="validity-legend"><span>Aprovada em {formatDay(today)}</span><strong>Vale até {formatDay(addPaymentDays(new Date(`${today}T12:00:00Z`), days))} ({days} {days === 1 ? "dia" : "dias"})</strong></div>
    <p className="form-microcopy">A loja tem até essa data para concluir a venda aprovada.</p>
  </section>;
}

export function FeesPreview({ initial }: { initial: { commission: string; trial: string; setup: string; monthly: string; block: string } }) {
  const v = useLive({ commission_percent: initial.commission, trial_days: initial.trial, setup_fee: initial.setup, monthly_fee: initial.monthly, setup_block_days: initial.block });
  const commissionBps = percentOr(v.commission_percent, initial.commission);
  const { commissionCents, storeReceivesCents } = commissionExample(commissionBps);
  const trial = parseWholeNumber(v.trial_days, 0, 365) ?? Number(initial.trial);
  const block = parseWholeNumber(v.setup_block_days, 0, 90) ?? Number(initial.block);
  const setup = moneyField(v.setup_fee) ?? moneyField(initial.setup) ?? 0, monthly = moneyField(v.monthly_fee) ?? moneyField(initial.monthly) ?? 0;
  return <div className="settings-visual-grid">
    <section className="detail-card"><Waterfall title="Antecipação de uma venda" caption={`Produto de ${formatCents(100_000)}`} format={formatCents} steps={[{ label: "Produto", value: 100_000 }, { label: `Comissão ${bpsText(commissionBps)}`, value: -commissionCents }, { label: "Loja recebe", value: storeReceivesCents, total: true }]} /></section>
    <section className="detail-card ladder" aria-labelledby="fee-cycle-title"><h2 id="fee-cycle-title">Ciclo de cobrança da loja</h2>
      <ol className="ladder-track">
        <li className="is-before"><i /><strong>Dia 0</strong><span>Cadastro aprovado, começa o período grátis</span></li>
        <li className="is-due"><i /><strong>Dia {trial}</strong><span>Setup de {formatCents(setup)} e 1ª mensalidade de {formatCents(monthly)}</span></li>
        <li className="is-after"><i /><strong>Dia {trial + block}</strong><span>Bloqueio se o setup seguir em atraso</span></li>
        <li className="is-due"><i /><strong>Todo mês</strong><span>Mensalidade de {formatCents(monthly)} no mesmo dia</span></li>
      </ol>
    </section>
  </div>;
}

export function CollectionPreview({ initial }: { initial: { fee: string; interest: string; before: string; after: string } }) {
  const v = useLive({ late_fee_percent: initial.fee, late_interest_percent: initial.interest, reminder_days_before: initial.before, overdue_reminder_days: initial.after });
  const example = lateExample(percentOr(v.late_fee_percent, initial.fee), percentOr(v.late_interest_percent, initial.interest));
  const before = parseWholeNumber(v.reminder_days_before, 0, 10) ?? Number(initial.before);
  const after = parseReminderDays(v.overdue_reminder_days) ?? parseReminderDays(initial.after) ?? [];
  return <div className="settings-visual-grid">
    <section className="detail-card ladder" aria-labelledby="ladder-title"><h2 id="ladder-title">Régua de uma parcela</h2>
      <ol className="ladder-track">
        {beforeReminderDays(before).map((day) => <li key={"b" + day} className="is-before"><i /><strong>{day === 1 ? "Véspera" : `${day} dias antes`}</strong><span>Lembrete do vencimento</span></li>)}
        <li className="is-due"><i /><strong>Vencimento</strong><span>{before > 0 ? "Boleto vence" : "Lembrete no dia"}</span></li>
        {after.map((day) => <li key={day} className="is-after"><i /><strong>{day} {day === 1 ? "dia" : "dias"} depois</strong><span>Lembrete de atraso</span></li>)}
      </ol>
      <div className="portal-summary">
        <div><small>Multa (uma vez)</small><strong>{bpsText(percentOr(v.late_fee_percent, initial.fee))}</strong></div>
        <div><small>Juros ao mês</small><strong>{bpsText(percentOr(v.late_interest_percent, initial.interest))}</strong></div>
        <div><small>Lembretes de atraso</small><strong>{after.length}</strong></div>
      </div>
    </section>
    <section className="detail-card"><Waterfall title="Parcela paga com 30 dias de atraso" caption={`Parcela de ${formatCents(10_000)}`} format={formatCents} steps={[{ label: "Parcela", value: 10_000 }, { label: "Multa", value: example.feeCents }, { label: "Juros 30 dias", value: example.interestCents }, { label: "Cliente paga", value: example.totalCents, total: true }]} /></section>
  </div>;
}

export function DiscountPreview({ initial }: { initial: string }) {
  const v = useLive({ max_discount_percent: initial });
  const bps = percentOr(v.max_discount_percent, initial);
  const off = Math.round(2000 * bps / 10000);
  return <section className="detail-card"><SegmentBar title="Em R$ 20,00 de multa e juros" caption="A parcela em si nunca tem desconto. Administradores não têm limite." parts={[
    { label: "Equipe pode descontar", value: bps, display: formatCents(off), detail: bpsText(bps), color: "var(--chart-2)" },
    { label: "Cliente paga no mínimo", value: 10000 - bps, display: formatCents(2000 - off), detail: bpsText(10000 - bps), color: "var(--chart-4)" },
  ]} /></section>;
}

export function OffersPreview({ initial }: { initial: { enabled: boolean; max: string; minPart: string; discount: string } }) {
  const v = useLive({ enabled: initial.enabled ? "on" : "", max_installments: initial.max, min_part_reais: initial.minPart, discount_percent: initial.discount });
  const on = v.enabled === "on";
  const minPart = moneyField(v.min_part_reais) ?? moneyField(initial.minPart) ?? 0;
  const options = offerOptions(parseWholeNumber(v.max_installments, 2, 24) ?? Number(initial.max), minPart);
  const discountBps = percentOr(v.discount_percent, initial.discount);
  return <section className="detail-card offer-band" aria-labelledby="offer-preview-title">
    <div><h2 id="offer-preview-title">Como o cliente vê</h2><p className="form-microcopy">Exemplo com {formatCents(30_000)} vencidos, já com multa e juros. Só aparecem as opções com parcela de pelo menos {formatCents(minPart)}.{discountBps > 0 ? ` O desconto de ${bpsText(discountBps)} na multa e nos juros entra no cálculo real de cada pedido, limitado ao desconto máximo em acordos.` : ""}</p></div>
    <figure className="phone-preview" aria-label="Prévia das ofertas no app do cliente"><div className="phone-screen"><span className="phone-notch" aria-hidden="true" /><small className="phone-app">CredMaisPay</small><p className="phone-hello">Regularize sua conta</p>
      {!on ? <div className="phone-notice is-empty"><strong>Ofertas desligadas</strong><span>O cliente não vê opções de acordo no app.</span></div>
        : <>{options.map(({ count, partCents }) => <div key={count} className="offer-option"><strong>{count === 1 ? "À vista" : `${count}x`}</strong><span>{formatCents(partCents)}{count > 1 ? " por mês" : ""}</span></div>)}<small className="phone-app">Uma pessoa do financeiro confirma o pedido</small></>}
    </div></figure>
  </section>;
}

export function PayoutPreview({ initial }: { initial: { enabled: boolean; min: string } }) {
  const v = useLive({ enabled: initial.enabled ? "on" : "", min_reais: initial.min });
  const on = v.enabled === "on";
  const min = moneyField(v.min_reais) ?? moneyField(initial.min) ?? 0;
  return <section className="detail-card" aria-labelledby="payout-modes-title"><h2 id="payout-modes-title">Três vendas no mesmo dia</h2>
    <div className="payout-modes">
      <div className={`payout-mode${on ? "" : " is-current"}`}><small>{on ? "Desligado" : "Em uso"}</small><strong>Uma transferência por venda</strong><ul>{[1, 2, 3].map((sale) => <li key={sale}><span>Venda {sale}</span><i aria-hidden="true" /><b>Pix</b></li>)}</ul></div>
      <div className={`payout-mode${on ? " is-current" : ""}`}><small>{on ? "Em uso" : "Desligado"}</small><strong>Uma transferência por dia</strong><ul className="is-grouped"><li><span>Vendas 1, 2 e 3</span><i aria-hidden="true" /><b>1 Pix</b></li></ul><p className="form-microcopy">{min > 0 ? `Abaixo de ${formatCents(min)} soma com o dia seguinte.` : "Sem valor mínimo."}</p></div>
    </div>
  </section>;
}

export function NoticePreview({ initialText, initialUntil }: { initialText: string; initialUntil: string }) {
  const v = useLive({ notice_text: initialText, notice_until: initialUntil });
  const text = v.notice_text.trim();
  return <section className="detail-card" aria-labelledby="notice-preview-title">
    <div className="gate-head"><h2 id="notice-preview-title">Como aparece</h2><span className={`notice-state${text ? " is-live" : ""}`}>{text ? "No ar ao salvar" : "Sem aviso"}</span></div>
    <div className="panel-mock" aria-hidden="true"><div className={`panel-mock-banner${text ? "" : " is-empty"}`}>{text || "Nenhum aviso: a faixa não aparece."}</div><div className="panel-mock-body"><i /><i /><i /></div></div>
    <p className="form-microcopy">{v.notice_until ? `Sai do ar em ${formatDay(v.notice_until)}.` : "Sem data de término: fica até você remover o texto."} Lojas e operadores veem a mesma faixa. {text.length}/300 caracteres.</p>
  </section>;
}

export function ContactPreview({ initial }: { initial: { legal_name: string; cnpj: string; phone: string; email: string; address: string } }) {
  const v = useLive(initial);
  const rows: [string, string][] = [["Administradora", v.legal_name], ["CNPJ", v.cnpj], ["Telefone", v.phone], ["E-mail", v.email], ["Endereço", v.address]];
  return <section className="detail-card" aria-labelledby="carne-preview-title"><h2 id="carne-preview-title">Como sai no carnê</h2>
    <figure className="carne-mock" aria-label="Prévia do rodapé do carnê">
      <div className="carne-mock-head"><b>CredMaisPay</b><span>Parcela 1 de 10 · vence 10/12</span></div>
      <dl>{rows.map(([label, value]) => <div key={label} className={value.trim() ? undefined : "is-missing"}><dt>{label}</dt><dd>{value.trim() || "Não aparece (vazio)"}</dd></div>)}</dl>
      <div className="carne-mock-code" aria-hidden="true">{Array.from({ length: 44 }, (_, index) => <i key={index} style={{ width: index % 3 ? 2 : 4 }} />)}</div>
    </figure>
  </section>;
}

export function WeekPreview({ initial }: { initial: { start: string; end: string; days: number[] } }) {
  const v = useLive({ hours_start: initial.start, hours_end: initial.end, hours_days: initial.days.join(",") });
  const start = parseWholeNumber(v.hours_start, 0, 23) ?? Number(initial.start), end = parseWholeNumber(v.hours_end, 1, 24) ?? Number(initial.end);
  const open = v.hours_days.split(",").filter(Boolean).map(Number);
  const valid = end > start;
  return <section className="detail-card" aria-labelledby="week-title"><h2 id="week-title">Semana de análise</h2>
    <p className="form-microcopy">{valid ? `${open.length} ${open.length === 1 ? "dia" : "dias"} por semana, das ${start}h às ${end}h (${(end - start) * open.length} horas).` : "O fim precisa ser depois do início."}</p>
    <div className="week-grid" role="img" aria-label={`Atendimento das ${start}h às ${end}h nos dias marcados`}>
      {WEEKDAYS.map((label, day) => <div key={label} className="week-row"><span>{label}</span><div>{Array.from({ length: 24 }, (_, hour) => <i key={hour} className={valid && open.includes(day) && hour >= start && hour < end ? "is-open" : undefined} />)}</div></div>)}
      <div className="week-row is-axis"><span /><div>{[0, 6, 12, 18, 24].map((hour) => <small key={hour} style={{ left: `${hour / 24 * 100}%` }}>{hour}h</small>)}</div></div>
    </div>
  </section>;
}

export function AutoApprovalPreview({ initial }: { initial: { enabled: boolean; max: string; paid: string } }) {
  const v = useLive({ auto_enabled: initial.enabled ? "on" : "", auto_max_reais: initial.max, auto_min_paid: initial.paid });
  const on = v.auto_enabled === "on";
  const max = moneyField(v.auto_max_reais) ?? moneyField(initial.max) ?? 0, paid = parseWholeNumber(v.auto_min_paid, 1, 100) ?? Number(initial.paid);
  return <section className={`detail-card gate-card${on ? "" : " is-off"}`} aria-labelledby="gate-title">
    <div className="gate-head"><h2 id="gate-title">Como uma ficha passa</h2><span className="gate-state">{on ? "Ligada" : "Desligada"}</span></div>
    <ol className="gate-flow">
      {[["Parecer consultivo da IA", "Recomenda aprovar; não decide sozinho"], ["Valor financiado", `Até ${formatCents(max)}`], ["Histórico do CPF", `${paid} ou mais parcelas pagas, nenhuma com atraso`], ["Sinais de atenção", "Nenhuma restrição, renda, outras lojas ou idade"], ["Documentos", "Nenhum marcado com problema"]].map(([title, text], index) => <li key={title}><b>{index + 1}</b><strong>{title}</strong><small>{text}</small></li>)}
      <li className="is-result"><b aria-hidden="true">✓</b><strong>{on ? "Aprovada sem analista" : "Vai para a fila"}</strong><small>{on ? "Só com parecer positivo e todas as regras. Se alguma falhar, segue para análise humana." : "Desligada, toda ficha segue para decisão humana."}</small></li>
    </ol>
  </section>;
}

export function ReferralPreview({ initial }: { initial: { enabled: boolean; benefit: string } }) {
  const v = useLive({ referral_enabled: initial.enabled ? "on" : "", referral_benefit_text: initial.benefit });
  const on = v.referral_enabled === "on" && v.referral_benefit_text.trim().length >= 3;
  return <section className="detail-card" aria-labelledby="referral-preview-title"><h2 id="referral-preview-title">Como o cliente vê</h2>
    <figure className="phone-preview" aria-label="Prévia do Indique e ganhe no app do cliente"><div className="phone-screen"><span className="phone-notch" aria-hidden="true" /><small className="phone-app">CredMaisPay</small><p className="phone-hello">Indique e ganhe</p>
      {on ? <div className="offer-option"><strong>{v.referral_benefit_text.trim()}</strong><span>Vale quando o indicado faz a primeira compra</span></div> : <div className="phone-notice is-empty"><strong>Programa desligado</strong><span>O cliente não vê o convite no app.</span></div>}
    </div></figure>
  </section>;
}

/** Month grids with the saved holidays marked, plus the date being typed in the new-holiday form. */
export function HolidayCalendar({ months, holidays }: { months: string[]; holidays: { day: string; name: string }[] }) {
  const typed = useLive({ "holiday-day": "" })["holiday-day"];
  const names = new Map(holidays.map((holiday) => [holiday.day, holiday.name]));
  const target = /^\d{4}-\d{2}-\d{2}$/.test(typed) ? typed : null;
  const shown = target && !months.includes(target.slice(0, 7)) ? [...months, target.slice(0, 7)].sort() : months;
  const title = (month: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T12:00:00Z`));
  return <div className="holiday-calendar">{shown.map((month) => <section className="detail-card" key={month} aria-label={title(month)}>
    <h3>{title(month)}</h3>
    <div className="holiday-grid">
      {WEEKDAYS.map((label) => <span key={label} className="holiday-weekday" aria-hidden="true">{label[0]}</span>)}
      {monthGrid(month).map((day, index) => day ? <span key={day} className={`${names.has(day) ? "is-holiday" : ""}${day === target ? " is-new" : ""}`} title={names.get(day) ?? (day === target ? "Novo feriado" : undefined)}>{Number(day.slice(8))}</span> : <span key={`pad-${index}`} aria-hidden="true" />)}
    </div>
  </section>)}</div>;
}
