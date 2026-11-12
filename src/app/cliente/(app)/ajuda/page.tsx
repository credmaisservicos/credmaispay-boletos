import Link from "next/link";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { customerRpc, requireCustomerOverview } from "@/lib/customer/session";
import { BoletoCheck } from "./boleto-check";
import { FaqSearch } from "./faq-search";
import { BackToAccount } from "../back-to-account";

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
  const overview = await requireCustomerOverview();
  const support = await customerRpc<{ phone: string | null; email: string | null; hours_start: number; hours_end: number; hours_days: number[] }>("public_support_info", {});
  const days = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const phone = (support?.phone ?? "").replace(/\D/g, "");
  const host = process.env.STORE_HOST?.toLowerCase();
  const lines = overview.purchases.flatMap((purchase) => [
    ...purchase.installments.flatMap((item) => item.digitable_line ? [{ line: item.digitable_line, label: `Parcela ${item.number} · ${purchase.product}`, status: item.status }] : []),
    ...(purchase.agreement?.installments ?? []).flatMap((item) => item.digitable_line ? [{ line: item.digitable_line, label: `Acordo ${item.number} · ${purchase.product}`, status: item.status }] : []),
  ]);
  return <>
    <BackToAccount /><div className="capp-page-heading"><h1 className="capp-title">Ajuda e segurança</h1><p>Confira boletos, evite golpes e tire dúvidas comuns.</p></div>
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
    <section className="capp-card">
      <div className="capp-card-head"><ShieldCheck size={18} /><h2>Como reconhecer o link oficial</h2></div>
      {host && <p className="capp-muted">O app oficial fica somente em <strong>https://{host}/cliente</strong>. Confira esse endereço na barra do navegador antes de digitar seu CPF ou código de acesso.</p>}
      <ul className="capp-bullets">
        <li>O endereço começa com <strong>https://</strong> e o nome termina exatamente {host ? <>em <strong>{host}</strong></> : "no domínio oficial da CredMaisPay"}, sem letras trocadas ou palavras a mais.</li>
        {host && <li>Endereços como “{host}.site.com” ou “{host.replace(".", "-")}.com”, ou com hífens e números extras, são falsos.</li>}
        <li>Links encurtados ou enviados por números desconhecidos podem levar a páginas falsas. Prefira abrir o app pelo ícone instalado no celular.</li>
        <li>A CredMaisPay nunca pede senha do banco, cartão ou pagamento por Pix a pessoa física.</li>
      </ul>
    </section>
    <section className="capp-section">
      <div className="capp-section-head"><h2>Perguntas frequentes</h2></div>
      <FaqSearch items={FAQ} />
    </section>
    <section className="capp-card">
      <h2 className="capp-form-title">Fale com a CredMaisPay</h2>
      {support && <p className="capp-muted">Atendimento {support.hours_days?.map((day) => days[day]).join(", ")}, das {support.hours_start}h às {support.hours_end}h. Pedidos feitos fora do horário são respondidos no próximo dia útil.</p>}
      <div className="capp-pay-actions">
        <Link className="capp-button" href="/cliente/atendimento">Abrir um pedido</Link>
        {phone.length >= 10 && <a className="capp-button is-secondary" href={`https://wa.me/55${phone}`} target="_blank" rel="noreferrer">WhatsApp oficial</a>}
        {phone.length >= 10 && <a className="capp-button is-secondary" href={`tel:+55${phone}`}>Ligar</a>}
      </div>
      <p className="capp-muted">Ouvidoria: se o atendimento não resolveu, abra um pedido com o assunto “Outro” e escreva “Ouvidoria”. {support?.email ? `Ou escreva para ${support.email}.` : ""}</p>
    </section>
    <section className="capp-card">
      <h2 className="capp-form-title">Dicas para ter o crédito aprovado</h2>
      <ul className="capp-bullets"><li>Envie fotos nítidas dos documentos e extratos recentes.</li><li>Informe a renda real; ela ajuda a definir parcelas que cabem no bolso.</li><li>Uma entrada maior ou menos parcelas facilitam a aprovação.</li><li>Pague em dia: o histórico conta nas próximas compras.</li></ul>
    </section>
  </>;
}
