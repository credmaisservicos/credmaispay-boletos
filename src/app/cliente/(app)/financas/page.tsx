import { requireCustomerOverview, openItems } from "@/lib/customer/session";
import { BudgetCalculator } from "./budget-calculator";
import { BackToAccount } from "../back-to-account";
import { formatCents } from "@/lib/ui/labels";
import Link from "next/link";
import { localDay } from "../format";
import { Progress } from "../progress";

const TIPS = [
  "Anote todas as parcelas num só lugar (adicione os vencimentos à agenda em Meus documentos).",
  "Pague primeiro o que tem multa e juros: as parcelas em atraso.",
  "Antes de uma nova compra, some as parcelas que você já tem.",
  "Guarde um pouco todo mês para imprevistos, mesmo que seja pouco.",
  "Prefira menos parcelas quando couber no orçamento: você paga menos acréscimo.",
  "Se apertar, peça renegociação cedo. Acordo antes do atraso é mais fácil.",
];

/** Simple budget calculator and money tips (information only). */
export default async function CustomerFinancePage() {
  const overview = await requireCustomerOverview();
  const items = openItems(overview);
  const monthly = items.filter((item) => item.due_on.slice(0, 7) === overview.today.slice(0, 7)).reduce((sum, item) => sum + Number(item.amount_cents), 0);
  const overdue = items.filter((item) => item.late).reduce((sum, item) => sum + Number(item.amount_cents), 0);
  const paidInstallments = overview.purchases.flatMap((purchase) => purchase.installments.filter((item) => item.status === "paid" && item.paid_at));
  const onTime = paidInstallments.filter((item) => item.paid_at && localDay(item.paid_at) <= item.due_on).length;
  const months = Array.from({ length: 6 }, (_, index) => { const date = new Date(`${overview.today.slice(0, 7)}-15T12:00:00Z`); date.setUTCMonth(date.getUTCMonth() + index); return date.toISOString().slice(0, 7); });
  const totals = months.map((month) => [month, items.filter((item) => item.due_on.slice(0, 7) === month).reduce((sum, item) => sum + Number(item.amount_cents), 0)] as const);
  const max = Math.max(1, ...totals.map(([, cents]) => cents));
  return <>
    <BackToAccount /><div className="capp-page-heading"><h1 className="capp-title">Planejar o orçamento</h1><p>Confira os vencimentos do crediário e estime quanto sobra no mês.</p></div>
    <section className="capp-finance-feature" aria-labelledby="budget-current-title">
      <h2 id="budget-current-title">Vencimentos deste mês</h2><strong className="capp-finance-amount sensitive-value">{formatCents(monthly)}</strong>
      <p className="capp-muted">{monthly > 0 ? "Total dos pagamentos em aberto com vencimento neste mês, incluindo os já atrasados." : "Nenhum pagamento em aberto vence neste mês."}</p>
      <div className="capp-finance-toolbar">
        <Link href={`/cliente/pagamentos?status=aberto&periodo=${overview.today.slice(0, 7)}`} className="capp-button">Ver próximos pagamentos</Link>
        {overdue > 0 && <Link href="/cliente/pagamentos?status=atraso" className="capp-back-link action-control">Atrasos em todos os meses · <span className="sensitive-value">{formatCents(overdue)}</span></Link>}
      </div>
    </section>
    <div className="capp-finance-split">
    <section className="capp-card">
      <h2 className="capp-form-title">Vencimentos dos próximos meses</h2>
      <p className="capp-muted">Totais em aberto por mês de vencimento.</p>
      <div className="capp-month-bars" role="list" aria-label="Parcelas por mês">{totals.map(([month, cents]) => <div key={month} role="listitem"><span aria-hidden style={{ height: `${cents ? Math.max(4, Math.round(cents / max * 100)) : 0}%` }} /><small><span className="sr-only">{new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`))}: <span className="sensitive-value">{formatCents(cents)}</span></span><span aria-hidden>{month.slice(5)}/{month.slice(2, 4)}</span><b aria-hidden className="capp-month-value sensitive-value">{formatCents(cents)}</b></small></div>)}</div>
    </section>
    <BudgetCalculator installmentsCents={monthly} />
    </div>
    {paidInstallments.length > 0 && <details className="capp-card capp-fold"><summary>Pontualidade</summary><div className="capp-fold-body"><p className="capp-muted">{onTime} de {paidInstallments.length} parcelas originais pagas até o vencimento.</p><Progress large value={onTime} max={paidInstallments.length} text={`${onTime} de ${paidInstallments.length} pagas em dia`} /></div></details>}
    <details className="capp-card capp-fold">
      <summary>Entender acréscimo, juros e CET</summary>
      <div className="capp-fold-body">
      <ul className="capp-bullets">
        <li><strong>Acréscimo</strong>: o valor que você paga a mais por comprar parcelado. Aparece no contrato e no resumo da compra.</li>
        <li><strong>Taxa mensal</strong>: o acréscimo dividido pelos meses, em porcentagem.</li>
        <li><strong>CET (custo efetivo total)</strong>: tudo o que você paga a mais, somado, em porcentagem ao mês e ao ano. É o melhor número para comparar crediários.</li>
        <li><strong>Multa e juros de atraso</strong>: só existem se a parcela atrasar. Pagando em dia, você não paga nada disso.</li>
      </ul>
      </div>
    </details>
    <details className="capp-card capp-fold"><summary>Dicas para planejar o orçamento</summary><div className="capp-fold-body">
      <ul className="capp-bullets">{TIPS.map((tip) => <li key={tip}>{tip}</li>)}</ul>
    </div></details>
  </>;
}
