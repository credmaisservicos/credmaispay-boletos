import { requireCustomerOverview, openItems } from "@/lib/customer/session";
import { BudgetCalculator } from "./budget-calculator";
import { BackToAccount } from "../back-to-account";
import { formatCents } from "@/lib/ui/labels";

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
  // Next six months of installments, late ones counted in the current month.
  const months = Array.from({ length: 6 }, (_, index) => { const date = new Date(`${overview.today.slice(0, 7)}-15T12:00:00Z`); date.setUTCMonth(date.getUTCMonth() + index); return date.toISOString().slice(0, 7); });
  const totals = months.map((month, index) => [month, items.filter((item) => index === 0 ? item.due_on.slice(0, 7) <= month : item.due_on.slice(0, 7) === month).reduce((sum, item) => sum + Number(item.amount_cents), 0)] as const);
  const max = Math.max(1, ...totals.map(([, cents]) => cents));
  return <>
    <BackToAccount /><div className="capp-page-heading"><h1 className="capp-title">Organize suas finanças</h1><p>Veja quanto das suas parcelas cai em cada mês e planeje o orçamento.</p></div>
    <section className="capp-card capp-money-summary" aria-label="Parcelas deste mês"><span>Parcelas que vencem este mês</span><strong className="sensitive-value">{formatCents(monthly)}</strong>{monthly === 0 && <span>Nada vence neste mês. Veja a próxima compra em Simular.</span>}</section>
    <section className="capp-card">
      <h2 className="capp-form-title">Parcelas dos próximos 6 meses</h2>
      <p className="capp-muted">Quanto do seu orçamento já está comprometido em cada mês.</p>
      <div className="capp-month-bars" role="list" aria-label="Parcelas por mês">{totals.map(([month, cents]) => <div key={month} role="listitem"><span aria-hidden style={{ height: `${cents ? Math.max(4, Math.round(cents / max * 100)) : 0}%` }} /><small><span className="sr-only">{new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`))}: <span className="sensitive-value">{formatCents(cents)}</span></span><span aria-hidden>{month.slice(5)}/{month.slice(2, 4)}</span><b aria-hidden className="capp-month-value sensitive-value">R$ {Math.round(cents / 100).toLocaleString("pt-BR")}</b></small></div>)}</div>
    </section>
    <BudgetCalculator installmentsCents={monthly} />
    <section className="capp-card">
      <h2 className="capp-form-title">Juros, acréscimo e CET: o que é cada um</h2>
      <ul className="capp-bullets">
        <li><strong>Acréscimo</strong>: o valor que você paga a mais por comprar parcelado. Aparece no contrato e no resumo da compra.</li>
        <li><strong>Taxa mensal</strong>: o acréscimo dividido pelos meses, em porcentagem.</li>
        <li><strong>CET (custo efetivo total)</strong>: tudo o que você paga a mais, somado, em porcentagem ao mês e ao ano. É o melhor número para comparar crediários.</li>
        <li><strong>Multa e juros de atraso</strong>: só existem se a parcela atrasar. Pagando em dia, você não paga nada disso.</li>
      </ul>
    </section>
    <section className="capp-card">
      <h2 className="capp-form-title">Dicas rápidas</h2>
      <ul className="capp-bullets">{TIPS.map((tip) => <li key={tip}>{tip}</li>)}</ul>
    </section>
  </>;
}
