import { loadCustomerOverview, openItems } from "@/lib/customer/session";
import { BudgetCalculator } from "./budget-calculator";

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
  const overview = (await loadCustomerOverview())!;
  const monthly = openItems(overview).filter((item) => item.due_on.slice(0, 7) === overview.today.slice(0, 7)).reduce((sum, item) => sum + Number(item.amount_cents), 0);
  return <>
    <h1 className="capp-title">Organize suas finanças</h1>
    <BudgetCalculator installmentsCents={monthly} />
    <section className="capp-card">
      <h2 className="capp-form-title">Dicas rápidas</h2>
      <ul className="capp-bullets">{TIPS.map((tip) => <li key={tip}>{tip}</li>)}</ul>
    </section>
  </>;
}
