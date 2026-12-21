import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import Link from "next/link";
import { AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { SettingsScreenHead } from "@/components/op/settings-proto";

export default async function OperatorHelpPage() {
  const { membership } = await requireOperator();
  const shortcuts = ["/ — ir para a busca", "Alt+Shift+F — abrir a fila de análise", "Analisar em sequência: a aprovar, x recusar, i pedir informação, d documentos, n próxima (nenhum atalho envia a decisão)", "A− / A+ no topo — tamanho do texto"];
  const sections = [
    { title: "Análise de crédito", items: [
      { q: "Por onde começo?", a: "Em Solicitações > Fila de análise: cliente aguardando na loja aparece primeiro. Use “Atribuir a mim” para outro operador não pegar a mesma.", href: "/operador/fila", link: "Fila de análise" },
      { q: "O que conferir?", a: "Siga o checklist da solicitação: documento, endereço, três extratos, renda, contatos e o histórico do CPF (botão “Visão do CPF”)." },
      { q: "Documento ruim", a: "Em Documentos, use “Marcar problema”. A loja é avisada e vê o motivo na solicitação." },
      ...(operatorCan(membership.operator_role, "credit") ? [{ q: "Avisos de CPF", a: "Restrição interna e limite manual só avisam. Você decide e registra o motivo.", href: "/operador/restricoes", link: "Restrições de CPF" }] : []),
      { q: "Recusei por engano", a: "Em até 30 dias, a solicitação recusada mostra “Reabrir análise”, com motivo na auditoria." },
    ] },
    { title: "Cobrança", items: [
      { q: "Rotina diária", a: "Comece em Cobrança > Hoje: a lista vem na ordem de prioridade (promessas quebradas, promessas para hoje, sem contato recente e maior atraso). Registre cada contato. Em Cobrança > Vencidas ficam todas as parcelas em atraso.", href: "/operador/cobranca-hoje", link: "Cobrança de hoje" },
      { q: "Cliente quer renegociar", a: "Na tela da venda, “Renegociar parcelas (acordo)”. A antecipação da loja não muda." },
      { q: "Pagamento fora do banco", a: "Use “Dar baixa manual” com a data e o valor recebido. A antecipação da loja não muda; a baixa só quita a parcela." },
    ] },
    { title: "Lojas e repasses", items: [
      { q: "Repasse com falha", a: "Confira a conta de recebimento da loja e use “Reenviar todas as falhas”.", href: "/operador/repasses", link: "Repasses" },
      { q: "Loja bloqueada por setup", a: "Na tela da loja, “Desbloquear temporariamente” por até 30 dias, com motivo." },
      { q: "Conta de recebimento alterada", a: "Operadores e a loja recebem aviso a cada troca. Confirme com a loja se não foi combinada." },
    ] },
    { title: "Dinheiro e conciliação", items: [
      { q: "Cobrança desconhecida", a: "Entrou dinheiro de uma cobrança que o sistema não conhece. Ache o pagador no extrato do banco, dê baixa manual no item certo ou devolva, e marque como conferido dizendo o que fez.", href: "/operador/conciliacao?tipo=unknown_charge", link: "Conciliação" },
      { q: "Pago em duplicidade", a: "O cliente pagou algo que já estava pago. Devolva pelo banco ou combine o crédito com o cliente; depois marque como conferido." },
      { q: "Pagamento não baixado", a: "Valor abaixo do devido ou item cancelado. Confira o valor no extrato; se for o caso, dê baixa manual na parcela e registre a conferência." },
      { q: "Repasse parado ou confirmação sem par", a: "Confira o extrato do banco antes de qualquer coisa. Use “Reconsultar” no repasse; o banco não paga duas vezes." },
    ] },
    { title: "Sistema", items: [
      { q: "Uma mensagem automática falhou", a: "Em Entregas e recuperação, abra a pendência, confira no provedor e use “Conferir e reenviar”. Resultado desconhecido nunca é reenviado sem comprovação.", href: "/operador/entregas", link: "Entregas e recuperação" },
      { q: "WhatsApp desconectou", a: "Em WhatsApp, cada remetente tem seu próprio QR. Use “Adicionar outro número” para configurar até dois (principal e contingência); para reconectar, leia novamente o QR daquele remetente. Os telefones que só recebem avisos internos são configurados separadamente.", href: "/operador/whatsapp", link: "WhatsApp" },
      { q: "Resposta pronta para repetir", a: "Em Respostas prontas, crie, duplique e edite. Os campos {primeiro_nome}, {nome}, {loja} e {protocolo} são preenchidos ao inserir.", href: "/operador/respostas", link: "Respostas prontas" },
      { q: "Pedido de dados do titular (LGPD)", a: "Registre o pedido e acompanhe o prazo de 15 dias. Use “Lembrar-me” para criar um lembrete no dia anterior ao fim do prazo.", href: "/operador/lgpd", link: "Pedidos LGPD" },
      { q: "Algo parou de rodar", a: "Em Saúde do sistema, veja qual rotina está atrasada e o histórico de falhas. A página se atualiza a cada minuto.", href: "/operador/saude", link: "Saúde do sistema" },
      { q: "Quem fez o quê", a: "Em Auditoria, filtre por loja, pessoa, tipo e período, e exporte o resultado em CSV. Em Segurança ficam as ações sensíveis e os alertas de acesso.", href: "/operador/auditoria", link: "Auditoria" },
    ] },
    { title: "Administração", items: [
      { q: "Avisos e horário", a: "Em Configurações > Visão geral: aviso de manutenção, horário de atendimento e a exigência de 2FA.", href: "/operador/configuracoes", link: "Configurações" },
      { q: "Pessoa perdeu o celular da 2FA", a: "Em Equipe, “Redefinir 2FA”, depois de confirmar a identidade. Fica na auditoria.", href: "/operador/equipe", link: "Equipe" },
      { q: "Lembretes ao cliente", a: "Textos de e-mail e WhatsApp em Mensagens > Automáticas.", href: "/operador/mensagens", link: "Mensagens automáticas" },
    ] },
  ];
  return <AdminScreen width="readable">
    <SettingsScreenHead eyebrow="Sistema" title="Ajuda" description="Guias curtos das tarefas do dia a dia e os atalhos de teclado do painel." />
    <AdminPanel className="card" title="Atalhos de teclado">
      <ul className="a2-shortcuts">{shortcuts.map((shortcut) => <li key={shortcut}>{shortcut}</li>)}</ul>
    </AdminPanel>
    {sections.map((section) => <AdminPanel key={section.title} title={section.title} className="a2-help-group">
      {section.items.map((item) => <details className="a2-help-item" key={item.q}>
        <summary>{item.q}</summary><p>{item.a}</p>{item.href && item.link && <Link href={item.href}>{item.link}</Link>}
      </details>)}
    </AdminPanel>)}
  </AdminScreen>;
}
