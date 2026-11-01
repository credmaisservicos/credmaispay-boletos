import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { loadCustomerOverview } from "@/lib/customer/session";
import { BoletoCheck } from "./boleto-check";

const FAQ: [string, string][] = [
  ["Como pago minha parcela?", "Em Início ou na compra, toque em “Copiar código do boleto” e pague no app do seu banco, internet banking ou lotérica. Também pode abrir o boleto em PDF."],
  ["Posso pagar antes do vencimento?", "Sim. Você pode pagar qualquer parcela a qualquer momento, inclusive adiantado."],
  ["Paguei atrasado. Quanto fica?", "O app mostra o valor atualizado do dia, com multa e juros previstos no contrato. Pague esse valor."],
  ["Quanto tempo leva para o pagamento aparecer?", "Normalmente até 2 dias úteis após o pagamento do boleto. Se passou disso, envie o comprovante pelo Atendimento."],
  ["Não consigo pagar. E agora?", "Peça uma renegociação no Atendimento. A CredMaisPay propõe um acordo com parcelas que caibam no seu bolso."],
  ["Quero mudar o dia de vencimento.", "Peça em Atendimento → “Mudar vencimento”. A CredMaisPay analisa e responde por aqui."],
  ["Como cancelo ou devolvo a compra?", "Fale com a loja e peça também em Atendimento → “Cancelamento”. O cancelamento depende das regras da loja e da CredMaisPay."],
  ["Onde vejo meu contrato?", "Em Mais → Meus documentos, ou na página de cada compra."],
  ["Meus dados estão errados.", "Peça em Atendimento → “Atualizar meus dados”."],
  ["Como peço meus dados ou a exclusão (LGPD)?", "Peça em Atendimento. Alguns dados de contrato e pagamento precisam ser guardados pelo prazo legal."],
];

const SCAMS = [
  "A CredMaisPay nunca pede o código de acesso por telefone ou WhatsApp.",
  "Não pague boletos recebidos por números desconhecidos. Confira abaixo se o código é seu.",
  "Desconfie de “descontos” para pagar na hora por Pix a uma pessoa física.",
  "O beneficiário dos boletos é sempre a CredMaisPay. Confira o nome antes de pagar.",
  "Na dúvida, pague só pelos boletos que aparecem aqui no app.",
];

/** Help center: FAQ, scam alerts and a check that a boleto code really belongs to the customer. */
export default async function CustomerHelpPage() {
  const overview = (await loadCustomerOverview())!;
  const lines = overview.purchases.flatMap((purchase) => [
    ...purchase.installments.flatMap((item) => item.digitable_line ? [{ line: item.digitable_line, label: `Parcela ${item.number} · ${purchase.product}`, status: item.status }] : []),
    ...(purchase.agreement?.installments ?? []).flatMap((item) => item.digitable_line ? [{ line: item.digitable_line, label: `Acordo ${item.number} · ${purchase.product}`, status: item.status }] : []),
  ]);
  return <>
    <h1 className="capp-title">Ajuda e segurança</h1>
    <section className="capp-card">
      <div className="capp-card-head"><ShieldAlert size={18} /><h2>Conferir se um boleto é seu</h2></div>
      <p className="capp-muted">Recebeu um boleto por mensagem? Cole o código (linha digitável) para ver se ele é de uma parcela sua.</p>
      <BoletoCheck known={lines} />
    </section>
    <section className="capp-card">
      <div className="capp-card-head"><ShieldAlert size={18} /><h2>Cuidado com golpes</h2></div>
      <ul className="capp-bullets">{SCAMS.map((text) => <li key={text}>{text}</li>)}</ul>
      <Link className="capp-button is-secondary" href="/cliente/atendimento?assunto=golpe">Avisar sobre um golpe</Link>
    </section>
    <section className="capp-section">
      <div className="capp-section-head"><h2>Perguntas frequentes</h2></div>
      {FAQ.map(([question, answer]) => <details key={question} className="capp-faq"><summary>{question}</summary><p>{answer}</p></details>)}
    </section>
    <Link className="capp-button" href="/cliente/atendimento">Falar com a CredMaisPay</Link>
  </>;
}
