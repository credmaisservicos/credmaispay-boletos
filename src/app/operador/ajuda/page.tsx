import { HelpPage } from "@/components/help-page";
import { requireOperator } from "@/lib/operator/context";

export default async function OperatorHelpPage() {
  await requireOperator();
  return <HelpPage eyebrow="Painel do operador" title="Ajuda" intro="Procedimento de cada tela. A decisão de crédito é sempre humana; o sistema só organiza e avisa." shortcuts={["/ — ir para a busca", "f — abrir a fila de análise", "A− / A+ no topo — tamanho do texto"]} sections={[
    { title: "Análise de crédito", items: [
      { q: "Por onde começo?", a: "Pela fila: cliente aguardando na loja aparece primeiro. Use “Atribuir a mim” para outro operador não pegar a mesma.", href: "/operador/fila", link: "Fila de análise" },
      { q: "O que conferir?", a: "Siga o checklist da solicitação: documento, endereço, três extratos, renda, contatos e o histórico do CPF (botão “Visão do CPF”)." },
      { q: "Documento ruim", a: "Em Documentos, use “Marcar problema”. A loja é avisada e vê o motivo na solicitação." },
      { q: "Avisos de CPF", a: "Restrição interna e limite manual só avisam. Você decide e registra o motivo.", href: "/operador/restricoes", link: "Restrições" },
      { q: "Recusei por engano", a: "Em até 30 dias, a solicitação recusada mostra “Reabrir análise”, com motivo na auditoria." },
    ] },
    { title: "Cobrança", items: [
      { q: "Rotina diária", a: "Abra Vencidas e cobrança: a agenda do dia mostra promessas e retornos; registre cada contato.", href: "/operador/vencidas", link: "Vencidas" },
      { q: "Cliente quer renegociar", a: "Na tela da venda, “Renegociar parcelas (acordo)”. O repasse da loja é preservado." },
      { q: "Pagamento fora do banco", a: "Use “Dar baixa manual” com a data e o valor recebido. O repasse da loja é gerado na hora." },
    ] },
    { title: "Lojas e repasses", items: [
      { q: "Repasse com falha", a: "Confira a conta de recebimento da loja e use “Reenviar todas as falhas”.", href: "/operador/repasses", link: "Repasses" },
      { q: "Loja bloqueada por setup", a: "Na tela da loja, “Desbloquear temporariamente” por até 30 dias, com motivo." },
      { q: "Conta de recebimento alterada", a: "Operadores e a loja recebem aviso a cada troca. Confirme com a loja se não foi combinada." },
    ] },
    { title: "Administração", items: [
      { q: "Avisos e horário", a: "Em Política de crédito: aviso de manutenção, horário de atendimento e a exigência de 2FA.", href: "/operador/configuracoes", link: "Política de crédito" },
      { q: "Pessoa perdeu o celular da 2FA", a: "Em Equipe, “Redefinir 2FA”, depois de confirmar a identidade. Fica na auditoria.", href: "/operador/equipe", link: "Equipe" },
      { q: "Lembretes ao cliente", a: "Textos de e-mail e WhatsApp em Mensagens ao cliente.", href: "/operador/mensagens", link: "Mensagens" },
    ] },
  ]} />;
}
