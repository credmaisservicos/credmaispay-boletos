/**
 * Store panel tutorial: static documentation of every /loja screen, checked against the pages and actions.
 * Plain data with erasable types only, so tests/store-tutorial.test.mjs imports it directly.
 * When a store screen changes (button names, roles, rules), update its guide here.
 */

/** Who can do it: everyone in the store, a staff capability (same rule as storeCan) or only the store admin. */
export type TutorialAccess = "todos" | "vender" | "financeiro" | "responsavel";
export type TutorialLink = { href: string; label: string; access?: TutorialAccess };
export type TutorialGuide = {
  slug: string;
  title: string;
  summary: string;
  access: TutorialAccess;
  steps: string[];
  notes: string[];
  links: TutorialLink[];
  related?: string[];
  /** Extra words for the search (synonyms people type). */
  keywords?: string;
};
export type TutorialSection = { id: string; title: string; summary: string; guides: TutorialGuide[] };

export const TUTORIAL_ACCESS: Record<TutorialAccess, string> = {
  todos: "toda a equipe da loja",
  vender: "responsável, gerente e vendedor",
  financeiro: "responsável, gerente e caixa",
  responsavel: "somente o responsável da loja",
};

export const TUTORIAL_SECTIONS: TutorialSection[] = [
  {
    id: "primeiros-passos",
    title: "Primeiros passos",
    summary: "Como o painel funciona, a tela inicial e onde encontrar cada coisa.",
    guides: [
      {
        slug: "primeiro-dia",
        title: "Roteiro do primeiro dia",
        summary: "Do convite à primeira solicitação acompanhada pela CredMaisPay.",
        access: "todos",
        keywords: "convite ativação recebimento 2FA importar homologação",
        steps: [
          "Abra o convite no e-mail do cadastro, defina a senha e entre na unidade certa.",
          "Em Minha conta, ative a verificação em duas etapas com o celular do titular do acesso.",
          "Confira os dados da unidade. O responsável deve validar a conta de recebimento antes de usar o crediário.",
          "Com permissão, baixe o modelo em Clientes, na opção Importar planilha. Inclua os produtos necessários no catálogo.",
          "Combine um teste em homologação com a CredMaisPay. Use cliente e documentos fictícios.",
          "No painel da loja, envie a primeira solicitação real com o acompanhamento da equipe CredMaisPay. Após a aprovação, acompanhe aceite, entrega e antecipação.",
        ],
        notes: ["Cada funcionário usa a própria conta. Os dados do cliente e o código recebido no celular são pessoais."],
        links: [
          { href: "/loja/tutorial/primeiro-dia-pdf", label: "Baixar roteiro em PDF" },
          { href: "/loja/conta", label: "Minha conta" },
          { href: "/loja/ajuda", label: "Ajuda da loja" },
        ],
      },
      {
        slug: "visao-geral",
        title: "Como funciona o crediário CredMaisPay",
        summary: "A loja vende; a CredMaisPay analisa o crédito, cobra as parcelas e antecipa a parte da loja.",
        access: "todos",
        keywords: "começar início funcionamento regras quem decide comissão",
        steps: [
          "A loja simula, consulta o CPF e envia a solicitação com os documentos do cliente.",
          "A equipe CredMaisPay analisa e decide. A loja acompanha a resposta em Solicitações.",
          "Com a aprovação válida, a loja conclui a venda, o cliente aceita o contrato e paga a entrada por Pix para a CredMaisPay.",
          "A CredMaisPay cobra as parcelas pelo carnê e pelo app do cliente.",
          "A loja recebe o valor da venda menos a comissão, antecipado por Pix em até 24 horas depois que a venda é concluída.",
        ],
        notes: [
          "A decisão de crédito é da CredMaisPay, nunca da loja nem de uma IA. Simulação e consulta de CPF não são aprovação.",
          "A loja não recebe parcelas no caixa nem emite boletos por conta própria.",
          "Dados e documentos de clientes são sigilosos (LGPD): não compartilhe.",
        ],
        links: [{ href: "/loja/ajuda", label: "Como funciona" }],
        related: ["tela-inicial", "perfis-de-acesso", "nova-solicitacao"],
      },
      {
        slug: "tela-inicial",
        title: "Usar a tela inicial",
        summary: "O resumo do dia: balcão, próximas ações, vendas do mês e solicitações recentes.",
        access: "todos",
        keywords: "início dashboard painel próximas ações balcão termo de responsabilidade primeiros passos",
        steps: [
          "Abra Início. No primeiro acesso de um funcionário, leia o Termo de responsabilidade e toque em Li e aceito.",
          "Em Agora no balcão, acompanhe quem está esperando resposta. Veja também Vendas no mês, Em análise e Esperando na loja.",
          "Com acesso ao financeiro, acompanhe A receber e abra os detalhes da antecipação.",
          "Em Próximas ações, resolva o que é com a loja: Ver pedido, Concluir venda, Ver entrada, Fazer aceite ou Abrir cliente.",
          "Use Nova solicitação e Precisa de ação no topo. Abra Todos os módulos para encontrar Simular parcelas, Ver cadastro pelo CPF e as demais rotinas.",
        ],
        notes: [
          "Em Primeiros passos, confira primeiro a conta de recebimento e a verificação em duas etapas. Complete os dados, prepare o catálogo e envie a primeira solicitação. Há atalhos opcionais para divulgar a ficha online e configurar a equipe.",
          "Uma aprovação vencida não aparece como ação: faça uma nova solicitação.",
        ],
        links: [{ href: "/loja", label: "Início" }, { href: "/loja/modulos", label: "Todos os módulos" }],
        related: ["visao-geral", "buscar"],
      },
      {
        slug: "dados-da-loja",
        title: "Atualizar os contatos da loja",
        summary: "Confira o cadastro oficial e atualize telefone, e-mail ou WhatsApp da unidade.",
        access: "responsavel",
        keywords: "perfil dados cnpj endereço whatsapp razão social",
        steps: [
          "Abra Dados da loja no menu Loja.",
          "Em WhatsApp da loja, informe o WhatsApp com DDD e toque em Salvar WhatsApp.",
          "Em Telefone e e-mail, atualize os contatos e toque em Salvar contatos.",
          "Se o cadastro oficial precisar de correção, toque em Solicitar correção.",
        ],
        notes: [
          "A CredMaisPay mantém o nome comercial, a razão social, o CNPJ e o endereço do cadastro.",
          "Somente o responsável da unidade pode editar os contatos da loja.",
        ],
        links: [{ href: "/loja/perfil", label: "Dados da loja", access: "todos" }],
        related: ["link-e-qr", "convidar-funcionario"],
      },
      {
        slug: "buscar",
        title: "Buscar cliente ou protocolo",
        summary: "Encontre um cliente pelo nome, CPF ou celular, ou uma solicitação pelo protocolo.",
        access: "todos",
        keywords: "busca procurar pesquisar protocolo cpf telefone",
        steps: [
          "Use a caixa de busca no topo do painel (atalho: tecla /).",
          "Digite pelo menos 2 caracteres: nome, CPF, celular ou protocolo.",
          "Abra o resultado em Solicitações ou Clientes. Guias do tutorial também aparecem na busca.",
        ],
        notes: ["A busca mostra só os clientes e solicitações da sua loja."],
        links: [{ href: "/loja/busca", label: "Buscar" }],
        related: ["lista-de-clientes", "acompanhar-solicitacao"],
      },
      {
        slug: "tela-da-tv",
        title: "Mostrar os números na TV da loja",
        summary: "Tela cheia com vendas do dia e do mês, fila de análise e meta, atualizada a cada minuto.",
        access: "todos",
        keywords: "tv televisão telão ao vivo meta",
        steps: [
          "Abra a tela da TV em um computador ou TV com navegador, já conectado ao painel.",
          "Veja Vendido hoje, Vendido no mês, Em análise, Aprovadas para concluir e, se houver, Meta do mês.",
          "Deixe a tela aberta: ela se atualiza sozinha a cada minuto.",
        ],
        notes: ["Aprovadas para concluir conta só as aprovações ainda dentro da validade."],
        links: [{ href: "/loja/tv", label: "Tela da TV" }],
        related: ["metas-e-ranking"],
      },
    ],
  },
  {
    id: "vendas",
    title: "Vendas e fichas",
    summary: "Do primeiro contato à solicitação enviada para análise.",
    guides: [
      {
        slug: "vendas-pagas",
        title: "Registrar uma venda paga e acompanhar o pós-venda",
        summary: "Registre vendas recebidas diretamente pela loja e organize garantia, troca, devolução ou assistência por item.",
        access: "vender",
        keywords: "venda direta balcão dinheiro pix cartão garantia troca devolução reparo assistência",
        steps: [
          "Abra Vendas pagas no menu Vender.",
          "Busque pelo nome, SKU ou código de barras. Depois de escanear um código único, pressione Enter para adicionar; se houver mais de uma correspondência, escolha o produto na lista.",
          "Em Registrar venda, adicione os produtos e variações, informe as quantidades e selecione Dinheiro, Pix ou cartão. Nome e telefone do cliente são opcionais.",
          "Confira a prévia e toque em Registrar venda paga. O sistema confirma o preço e o estoque do catálogo.",
          "Em Vendas recentes, abra a venda para ver os itens e o pagamento registrado.",
          "Use Imprimir comprovante para entregar um resumo da venda ao cliente. Ele é interno e não substitui documento fiscal.",
          "Na venda, abra Garantia e pós-venda no item correspondente, escolha o tipo de atendimento e registre a descrição. Depois, atualize a situação e o histórico conforme o atendimento avançar.",
        ],
        notes: [
          "Essa venda é recebida pela loja e fica separada do crediário CredMaisPay.",
          "O atendimento registra o histórico, mas não processa reembolso, troca do pagamento nem ajuste de estoque.",
        ],
        links: [{ href: "/loja/vendas-pagas", label: "Vendas pagas pela loja" }, { href: "/loja/caixa", label: "Movimento do dia" }],
      },
      {
        slug: "simular-parcelas",
        title: "Simular parcelas no balcão",
        summary: "Mostre as parcelas possíveis sem CPF e sem documentos.",
        access: "vender",
        keywords: "simulador simulação parcelas valor entrada frequência orçamento",
        steps: [
          "Abra Simular parcelas no menu Vendas.",
          "Escolha o Produto (opcional) ou informe o Valor da venda, a Entrada e a Frequência.",
          "Veja Condições e Parcelas possíveis.",
          "Toque em Usar para abrir uma solicitação já preenchida, ou em Enviar ao cliente pelo WhatsApp para mandar a opção escolhida.",
        ],
        notes: [
          "É uma estimativa com as condições atuais da loja. A CredMaisPay pode aprovar condições diferentes.",
          "Para o cliente simular sozinho, use o simulador público em Etiquetas e cartazes.",
        ],
        links: [{ href: "/loja/simulador", label: "Simular parcelas" }],
        related: ["consultar-cpf", "nova-solicitacao", "etiquetas"],
      },
      {
        slug: "consultar-cpf",
        title: "Buscar cliente pelo CPF",
        summary: "Veja se o cliente já compra no crediário, se tem algo em aberto ou em atraso.",
        access: "vender",
        keywords: "cpf consulta rápida histórico restrição atraso",
        steps: [
          "Abra Buscar cliente pelo CPF pelo botão da tela inicial ou pelos atalhos da Ajuda.",
          "Digite o CPF do cliente.",
          "Leia o resultado: Nenhum histórico no crediário, Cliente já conhecido no crediário, Cliente com parcela em atraso ou CPF com restrição na CredMaisPay.",
          "Siga para Simular parcelas ou Nova solicitação.",
        ],
        notes: [
          "A busca é gratuita e usa o histórico da CredMaisPay. A consulta de crédito de dados externos fica em Consulta de crédito (bureau).",
          "A decisão de crédito é sempre do analista da CredMaisPay.",
        ],
        links: [{ href: "/loja/consulta", label: "Buscar cliente pelo CPF" }],
        related: ["consulta-de-credito", "nova-solicitacao"],
      },
      {
        slug: "nova-solicitacao",
        title: "Enviar uma nova solicitação",
        summary: "Preencha os dados do cliente e da venda, anexe os documentos, revise e envie para análise.",
        access: "vender",
        keywords: "solicitação ficha proposta documentos enviar análise rg cnh extrato comprovante renda rascunho",
        steps: [
          "Toque em Nova solicitação.",
          "Em Cliente, preencha nome, CPF, nascimento, celular, e-mail, profissão, renda e endereço. Toque em Continuar para proposta.",
          "Em Proposta, escolha o produto ou descreva, informe Valor da venda, Entrada (ou Sem entrada), Quantidade de parcelas, Frequência de pagamento e Vencimento da primeira parcela. Toque em Continuar para documentos.",
          "Em Documentos, envie Identidade (RG ou CNH), Comprovante de endereço, Extratos dos 3 meses e Comprovante de renda. Dá para enviar pelo celular.",
          "Toque em Revisar solicitação, confira, marque a autorização do cliente e toque em Confirmar e enviar para análise.",
        ],
        notes: [
          "Arquivos em PDF, JPG ou PNG, até 20 MB cada. Os extratos precisam ser de três meses diferentes.",
          "A entrada precisa ser menor que o valor da venda. O limite de parcelas é o da sua loja.",
          "Só marque a autorização se o cliente apresentou o documento original com foto e autorizou o envio dos dados.",
          "Saiu antes de enviar? A ficha fica em Rascunhos para continuar depois.",
        ],
        links: [{ href: "/loja/solicitacoes/nova", label: "Nova solicitação" }],
        related: ["acompanhar-solicitacao", "simular-parcelas", "fichas-online"],
      },
      {
        slug: "acompanhar-solicitacao",
        title: "Acompanhar a análise e responder pedidos",
        summary: "Veja a situação de cada solicitação e envie o que a análise pediu.",
        access: "todos",
        keywords: "situação status análise falta informação aprovada recusada expirada pedido conversa",
        steps: [
          "Abra Solicitações. Os cartões Precisa de ação, Em análise, Vendidas e Rascunhos ajudam você a encontrar as fichas.",
          "Busque por nome, CPF, telefone ou protocolo, ou use Filtros e ordenação.",
          "Abra a solicitação para ver quem precisa agir, a resposta da análise e a conversa com a CredMaisPay.",
          "Se aparecer Falta informação (sua vez), toque em Enviar documentos e complemente.",
          "Se aprovada, conclua a venda dentro da validade. Se vencer, use Nova solicitação ou Refazer com ajustes.",
        ],
        notes: [
          "Situações: Rascunho, Aguardando análise, Em análise, Falta informação (sua vez), Aprovada, Recusada, Venda concluída, Cancelada e Aprovação expirada.",
          "A decisão é da CredMaisPay. Cada abertura de documento fica registrada na auditoria.",
          "Arquivar solicitação vale para recusadas, canceladas e vendidas. Exportar CSV traz CPFs completos e exige permissão de exportação.",
          "Só o responsável pode transferir uma solicitação para outro vendedor.",
        ],
        links: [{ href: "/loja/solicitacoes", label: "Solicitações" }, { href: "/loja/solicitacoes?filtro=acao", label: "Precisa de ação" }, { href: "/loja/solicitacoes/exportar", label: "Exportar CSV", access: "vender" }],
        related: ["concluir-venda", "cancelar-solicitacao"],
      },
      {
        slug: "fichas-online",
        title: "Atender as fichas online",
        summary: "Fichas que o cliente preencheu pelo link da loja, prontas para virar solicitação.",
        access: "todos",
        keywords: "ficha online link cliente preencheu descartar whatsapp origem",
        steps: [
          "Abra Balcão › Fichas online.",
          "Para cuidar de várias fichas abertas, marque as da mesma página e escolha Atribuir responsável ou Descartar da fila, conforme seu acesso.",
          "Filtre por Para atender, Somente novas, Em atendimento, Todas ou Descartadas.",
          "Toque em Conferir e criar solicitação: a ficha abre em Nova solicitação para você revisar e enviar.",
          "Use Chamar no WhatsApp para falar com o cliente, ou Descartar se não for seguir.",
        ],
        notes: [
          "Situações: Nova, Em atendimento, Virou solicitação e Descartada.",
          "Ficha recebida não é crédito aprovado. Abrir a solicitação e enviar pede o perfil de vendas.",
        ],
        links: [{ href: "/loja/fichas", label: "Fichas online" }],
        related: ["link-e-qr", "nova-solicitacao"],
      },
      {
        slug: "orcamentos",
        title: "Registrar orçamentos e interessados",
        summary: "Guarde orçamentos com validade e acompanhe clientes interessados até a proposta.",
        access: "vender",
        keywords: "orçamento oportunidade interessado interesse proposta validade",
        steps: [
          "Abra Solicitações › Orçamentos e oportunidades e toque em + Novo orçamento.",
          "Busque o cliente (ele precisa estar cadastrado), preencha Válido até, Próximo contato e Etapa e toque em Salvar orçamento.",
          "Em Orçamentos salvos, use Iniciar proposta enquanto o orçamento estiver válido, ou Encerrar orçamento.",
          "Em Clientes interessados, use Preparar orçamento, Registrar contato ou Encerrar interesse.",
        ],
        notes: ["O orçamento não aprova crédito nem gera cobrança.", "Cada lista tem Exportar CSV com até 5.000 linhas."],
        links: [{ href: "/loja/orcamentos", label: "Orçamentos e oportunidades" }, { href: "/loja/exportar-modulos?modulo=orcamentos", label: "Exportar orçamentos" }],
        related: ["agenda", "funil-comercial"],
      },
      {
        slug: "agenda",
        title: "Organizar a agenda de retornos",
        summary: "Retornos de orçamento, validades, interessados e pós-venda em uma só lista.",
        access: "vender",
        keywords: "agenda retorno lembrete contato reagendar",
        steps: [
          "Abra Solicitações › Agenda da loja.",
          "Filtre por Tipo e Período (Atrasados, Hoje, Próximos, Sem data) e toque em Filtrar agenda.",
          "Em cada item, use Registrar contato ou reagendar, escreva o Resultado do contato e a nova data e toque em Salvar contato e data.",
        ],
        notes: ["Outras mudanças são feitas no módulo de origem: orçamento, interesse ou pós-venda."],
        links: [{ href: "/loja/agenda", label: "Agenda da loja" }],
        related: ["orcamentos", "pos-venda"],
      },
      {
        slug: "funil-comercial",
        title: "Ler o funil comercial",
        summary: "De interesses a vendas: quantos avançaram em cada etapa no período.",
        access: "vender",
        keywords: "funil conversão comercial interesses orçamentos propostas",
        steps: [
          "Abra Solicitações › Funil comercial.",
          "Escolha Últimos 7, 30 ou 90 dias, ou Desde e Até, e toque em Consultar.",
          "Leia as etapas Interesses, Orçamentos, Propostas iniciadas, Aprovadas e Vendas.",
        ],
        notes: ["Vendas efetivadas não representa recebimentos nem saldo de caixa."],
        links: [{ href: "/loja/funil-comercial", label: "Funil comercial" }],
        related: ["orcamentos", "saude-da-carteira"],
      },
    ],
  },
  {
    id: "contrato",
    title: "Venda, contrato e aceite",
    summary: "Concluir a venda aprovada, o aceite do contrato e a entrada.",
    guides: [
      {
        slug: "concluir-venda",
        title: "Concluir a venda aprovada",
        summary: "Confirme a venda dentro da validade da aprovação e crie as parcelas.",
        access: "vender",
        keywords: "concluir venda aprovada validade vencimento primeira parcela venda em uma tela",
        steps: [
          "Abra a solicitação aprovada pelo botão Concluir venda ou pelo filtro Precisa de ação em Solicitações.",
          "Toque em Concluir venda. Na Venda em uma tela, siga Confirmar a venda, Receber a entrada, Aceite do contrato e Entregar o carnê.",
          "Escolha o Vencimento da primeira parcela, entre hoje e os próximos 90 dias, e toque em Confirmar venda.",
        ],
        notes: [
          "A aprovação tem validade: depois dela não dá para concluir.",
          "A confirmação cria as parcelas, que a CredMaisPay cobra do cliente.",
          "A loja recebe o valor da venda menos a comissão, antecipado por Pix em até 24 horas depois que a venda é concluída.",
        ],
        links: [{ href: "/loja/solicitacoes?filtro=acao", label: "Solicitações para agir" }],
        related: ["aceite-do-contrato", "entrada", "recebimentos"],
      },
      {
        slug: "aceite-do-contrato",
        title: "Fazer o aceite do contrato",
        summary: "O cliente aceita pelo QR ou link no celular dele, ou no balcão depois de confirmar o código.",
        access: "vender",
        keywords: "contrato aceite assinatura qr código balcão",
        steps: [
          "Depois de confirmar a venda, mostre o QR do contrato: o cliente aceita no celular dele. A tela atualiza sozinha.",
          "Para aceitar no balcão, primeiro use Confirmar o código do cliente com o código que ele recebeu no celular ou e-mail.",
          "Com o código confirmado, o Aceite no balcão fica disponível por 24 horas.",
          "Se o cliente ainda não aceitou, use Lembrar do aceite do contrato para avisar pelo WhatsApp.",
        ],
        notes: [
          "O aceite fica registrado com data, hora e aparelho.",
          "Entregue o produto só depois do aceite. Registre em Entrega do produto e toque em Salvar entrega.",
          "Se o contrato não estiver disponível, fale com a CredMaisPay.",
        ],
        links: [{ href: "/loja/solicitacoes", label: "Solicitações" }],
        related: ["concluir-venda", "entrada", "resumo-e-carne"],
      },
      {
        slug: "entrada",
        title: "Receber a entrada",
        summary: "Confira quem precisa pagar a entrada e se a loja precisa enviá-la à CredMaisPay.",
        access: "vender",
        keywords: "entrada pix pagamento sinal",
        steps: [
          "Na venda, mostre o Pix ao cliente. Se ele já pagou em dinheiro na loja, gere o Pix para envio da entrada à CredMaisPay.",
          "Acompanhe a confirmação na própria tela.",
          "Se a entrada foi paga por outro meio combinado, use Registrar entrada recebida por outro meio na solicitação.",
          "Se o cliente ainda não pagou, use Lembrar da entrada pelo WhatsApp. Se ele já pagou em dinheiro à loja, acompanhe o envio da entrada à CredMaisPay.",
        ],
        notes: [
          "Não considere a entrada paga só por um comprovante: espere a confirmação no sistema.",
          "Pix Automático só aparece para parcelas mensais ou semanais.",
        ],
        links: [{ href: "/loja/solicitacoes", label: "Solicitações" }],
        related: ["concluir-venda", "aceite-do-contrato"],
      },
      {
        slug: "resumo-e-carne",
        title: "Entregar o resumo e o carnê",
        summary: "Resumo da compra, recibo da entrada e carnê com os boletos da CredMaisPay.",
        access: "todos",
        keywords: "resumo recibo carnê boleto imprimir pdf whatsapp",
        steps: [
          "Na solicitação vendida, abra Resumo e recibo.",
          "Use Enviar no WhatsApp ou Imprimir ou salvar em PDF.",
          "Em Parcelas da venda, toque em Abrir carnê para imprimir, ou em Abrir boleto em uma parcela.",
          "Mostre ao cliente o app do cliente, onde ele acompanha e paga as parcelas.",
        ],
        notes: ["O cliente deve pagar somente pelos boletos da CredMaisPay."],
        links: [{ href: "/loja/solicitacoes?filtro=vendidas", label: "Vendas concluídas" }],
        related: ["cobrancas-da-carteira", "pos-venda"],
      },
      {
        slug: "cancelar-solicitacao",
        title: "Cancelar uma solicitação ou venda",
        summary: "Cancele antes da venda ou peça o cancelamento de uma venda à CredMaisPay.",
        access: "vender",
        keywords: "cancelar cancelamento desistiu devolução",
        steps: [
          "Abra a solicitação.",
          "Antes da venda, use Cancelar solicitação e escolha o motivo (por exemplo, Cliente desistiu da compra).",
          "Depois da venda, use Pedir cancelamento e explique o motivo (5 a 280 caracteres). A CredMaisPay analisa o pedido.",
          "Mudou de ideia? Use Desistir do pedido enquanto ele não for resolvido.",
        ],
        notes: ["Devolução de valores é tratada pela CredMaisPay, não pelo caixa da loja."],
        links: [{ href: "/loja/solicitacoes", label: "Solicitações" }],
        related: ["pos-venda", "abrir-chamado"],
      },
    ],
  },
  {
    id: "cobrancas",
    title: "Carnê e cobranças",
    summary: "Quem cobra é a CredMaisPay; a loja orienta o cliente.",
    guides: [
      {
        slug: "cobrancas-da-carteira",
        title: "Orientar clientes em atraso",
        summary: "Lista dos clientes com parcela em atraso, para lembrar de pagar pelo app.",
        access: "todos",
        keywords: "cobrança atraso inadimplente atrasado acordo",
        steps: [
          "Abra a lista Clientes em atraso (pela Saúde da carteira ou pelo filtro de Clientes).",
          "Toque em Orientar no WhatsApp ou ligue para o cliente.",
          "Oriente a pagar pelo app do cliente ou a pedir um acordo à CredMaisPay.",
        ],
        notes: [
          "Quem cobra é a CredMaisPay. A loja não recebe parcelas no caixa nem envia boletos próprios.",
        ],
        links: [{ href: "/loja/cobrancas", label: "Clientes em atraso" }, { href: "/loja/clientes?filtro=atraso", label: "Em Clientes" }],
        related: ["resumo-e-carne", "saude-da-carteira"],
      },
      {
        slug: "pos-venda",
        title: "Registrar o pós-venda",
        summary: "Entregas, trocas e devoluções no histórico da compra.",
        access: "vender",
        keywords: "pós-venda entrega troca devolução atendimento",
        steps: [
          "Abra Solicitações › Pós-venda e toque em Registrar evento.",
          "Escolha a Venda e o Evento (Entrega agendada, Entregue, Troca solicitada, Devolução solicitada, Em análise ou Resolvida).",
          "Para agendamento, informe a data. Escreva a Descrição e toque em Registrar no histórico.",
        ],
        notes: ["Os registros não mudam dívida, estoque nem dinheiro. Para cancelar ou devolver valores, abra a compra e peça à CredMaisPay."],
        links: [{ href: "/loja/pos-venda", label: "Pós-venda" }],
        related: ["cancelar-solicitacao", "agenda"],
      },
    ],
  },
  {
    id: "clientes",
    title: "Clientes",
    summary: "Cadastro, ficha do cliente, importação e nova compra.",
    guides: [
      {
        slug: "lista-de-clientes",
        title: "Encontrar e organizar clientes",
        summary: "Lista com segmentos: recorrentes, em atraso, aniversariantes, com lembrete e mais.",
        access: "todos",
        keywords: "clientes lista aniversário recorrente arquivar exportar",
        steps: [
          "Abra Clientes.",
          "Escolha um segmento: Todos os clientes, Recorrentes, Com parcela em atraso, Aniversário hoje, Aniversariantes do mês, Com lembrete, Sem compra há 6 meses ou Arquivados.",
          "Busque por nome, CPF ou celular e filtre por bairro e valor das compras.",
          "Use o menu da linha para Arquivar cadastro ou Restaurar cadastro.",
        ],
        notes: [
          "A lista mostra CPF e telefone mascarados.",
          "Exportar CSV é para quem tem vendas e financeiro (responsável e gerente).",
          "Só dá para excluir um cadastro nunca utilizado.",
        ],
        links: [{ href: "/loja/clientes", label: "Clientes" }],
        related: ["ficha-do-cliente", "cadastrar-cliente"],
      },
      {
        slug: "cadastrar-cliente",
        title: "Cadastrar ou importar clientes",
        summary: "Compartilhe o cadastro da unidade, cadastre no balcão ou importe a carteira de uma planilha.",
        access: "vender",
        keywords: "cadastrar cliente link cadastro importar planilha csv modelo",
        steps: [
          "Para o cliente se cadastrar sozinho, abra Clientes, entre em Cadastro de clientes e compartilhe o link da unidade. O cadastro aparece nessa tela depois que ele confirma o e-mail.",
          "Em Clientes, toque em Cadastrar cliente, preencha nome, CPF, telefone e e-mail e toque em Salvar cadastro.",
          "Para importar, toque em Importar planilha e em Baixar modelo.",
          "Preencha nome, cpf e telefone (email e nascimento são opcionais) e salve como .csv.",
          "Na planilha, confira a ligação das colunas e toque em Usar colunas. Confirme a base legal, gere a prévia e aplique as linhas válidas.",
          "Use Salvar modelo para reutilizar a ligação na unidade. Baixar erros (CSV) indica as linhas que precisam de correção no arquivo original.",
        ],
        notes: ["CSV, Excel (.xlsx) e JSON aceitam até 500 cadastros PF por lote. Por padrão, os CPFs já cadastrados recebem apenas os campos vazios.", "Com permissão de edição, a coluna Observação interna acrescenta uma nota à ficha e preserva as notas anteriores.", "Cadastrar não abre proposta de crédito."],
        links: [{ href: "/loja/clientes/cadastros", label: "Cadastro de clientes pelo link" }, { href: "/loja/clientes/novo", label: "Cadastrar cliente" }, { href: "/loja/clientes/importar", label: "Importar clientes" }],
        related: ["ficha-do-cliente", "nova-solicitacao"],
      },
      {
        slug: "ficha-do-cliente",
        title: "Usar a ficha do cliente",
        summary: "Dados, notas e lembretes, etiquetas, contatos de referência e compras do cliente.",
        access: "todos",
        keywords: "ficha cliente nota lembrete etiqueta referência editar favorito",
        steps: [
          "Em Clientes, abra o cliente.",
          "Em Notas e contatos, escreva uma nota ou lembrete, escolha o tipo e, se quiser, a data em Lembrar em.",
          "Em Etiquetas, use Editar etiquetas ou marque Cliente favorito.",
          "Em Contatos de referência, toque em Adicionar (até 5).",
          "Use Oferecer nova compra, Simular ou Nova solicitação. Para corrigir dados, use Editar cadastro no menu Ações.",
        ],
        notes: [
          "Peça autorização ao cliente antes de anotar contatos de referência.",
          "O CPF não muda. Telefone e e-mail ficam travados quando estão ligados ao acesso do cliente.",
          "Só quem escreveu a nota (ou o responsável) pode editá-la ou excluí-la.",
        ],
        links: [{ href: "/loja/clientes", label: "Clientes" }],
        related: ["lista-de-clientes", "nova-compra"],
      },
      {
        slug: "nova-compra",
        title: "Convidar clientes para nova compra",
        summary: "Clientes sem atraso e com metade das parcelas paga.",
        access: "vender",
        keywords: "recompra nova compra oferta fidelização",
        steps: [
          "Abra Clientes › Prontos para nova compra.",
          "Filtre por Quitaram tudo ou Ainda pagando e escolha a ordenação.",
          "Toque em Enviar oferta (WhatsApp) ou em Nova solicitação.",
        ],
        notes: ["O convite é comercial. A nova solicitação passa pela análise normal."],
        links: [{ href: "/loja/recompra", label: "Prontos para nova compra" }],
        related: ["ficha-do-cliente", "nova-solicitacao"],
      },
    ],
  },
  {
    id: "consultas",
    title: "Consultas de crédito",
    summary: "Consultas pagas de bureau, com saldo pré-pago e confirmação de finalidade.",
    guides: [
      {
        slug: "consulta-de-credito",
        title: "Fazer uma consulta de crédito",
        summary: "Consulta de bureau por CPF ou CNPJ, paga com o saldo da loja.",
        access: "vender",
        keywords: "consulta crédito bureau serasa cpf cnpj saldo lgpd pacote",
        steps: [
          "Abra Consultas › Consultar.",
          "Informe o CPF ou CNPJ (e o CEP, quando o item pedir).",
          "Escolha os itens ou um dos Pacotes prontos e confira Total estimado, Saldo agora e Saldo depois.",
          "Marque a confirmação de autorização ou finalidade legítima (LGPD) e toque em Consultar.",
          "Abra o resultado e, se precisar, use Baixar PDF.",
        ],
        notes: [
          "Só consulte com autorização do consultado ou finalidade legítima (análise de crédito ou prevenção à fraude).",
          "Sem saldo suficiente, a consulta não é feita. Itens que o bureau não retorna voltam para o saldo.",
          "O resultado é informação de apoio: a decisão de crédito continua com o analista da CredMaisPay.",
        ],
        links: [{ href: "/loja/consultas", label: "Consultar" }, { href: "/loja/consultas/precos", label: "Preços", access: "todos" }],
        related: ["recarregar-saldo", "historico-consultas"],
      },
      {
        slug: "recarregar-saldo",
        title: "Recarregar o saldo de consultas",
        summary: "Gere um Pix de recarga e configure o alerta de saldo baixo.",
        access: "financeiro",
        keywords: "recarga saldo pix consultas alerta",
        steps: [
          "Abra Consultas › Recarregar saldo.",
          "Em Nova recarga, informe o valor e toque em Gerar Pix da recarga.",
          "Pague pelo QR ou por Copiar código Pix e toque em Atualizar situação.",
          "Em Consultar, ajuste o Alerta de saldo baixo e toque em Salvar alerta (0 desliga).",
        ],
        notes: [
          "Mínimo R$ 50,00 e máximo R$ 10.000,00 por recarga.",
          "O saldo muda só depois da confirmação do pagamento. Não gere outro Pix para repetir o mesmo pagamento.",
        ],
        links: [{ href: "/loja/consultas/recarga", label: "Recarregar saldo" }],
        related: ["consulta-de-credito", "historico-consultas"],
      },
      {
        slug: "historico-consultas",
        title: "Ver consultas feitas, extrato e preços",
        summary: "Histórico das consultas, extrato do saldo e tabela de preços.",
        access: "todos",
        keywords: "histórico extrato preços tabela consultas estorno",
        steps: [
          "Abra Consultas › Consultas feitas.",
          "Filtre por situação, documento, tipo de movimento e datas e toque em Aplicar filtros.",
          "Veja Consultas e Extrato do saldo (recargas, consultas, estornos e ajustes).",
          "Em Preços, consulte o valor de cada item. Ver a tabela não consome saldo.",
        ],
        notes: ["Essas telas abrem para quem tem perfil de vendas ou de financeiro."],
        links: [{ href: "/loja/consultas/historico", label: "Consultas feitas" }, { href: "/loja/consultas/precos", label: "Preços" }],
        related: ["consulta-de-credito", "recarregar-saldo"],
      },
    ],
  },
  {
    id: "produtos",
    title: "Produtos e estoque",
    summary: "Catálogo, estoque e etiquetas de preço.",
    guides: [
      {
        slug: "cadastrar-produto",
        title: "Cadastrar produtos e planos",
        summary: "Produto ou serviço com preço, plano no carnê, estoque e fotos.",
        access: "responsavel",
        keywords: "produto serviço catálogo preço plano sku código de barras variação",
        steps: [
          "Abra Produtos e toque em Novo produto ou serviço.",
          "Preencha O que você vende (nicho e categoria), Preço e plano no carnê, Características, Estoque e Fotos.",
          "Confira o Resumo e toque em Cadastrar.",
          "Para mudar depois, use Editar, Duplicar produto, Desativar produto ou Reativar produto no menu.",
          "Em Ajustar preços em lote, confira a prévia dos valores antes de aplicar. Preços bloqueados pela matriz ficam fora do reajuste.",
          "Em Importar produtos, selecione CSV, Excel (.xlsx) ou JSON. Confira cada mudança na prévia. O modo padrão cadastra novos produtos e completa campos vazios.",
          "No CSV ou Excel, confirme as colunas em Usar colunas. Salve o modelo para a próxima vez ou baixe os erros a partir da prévia.",
          "Em Importar NF-e, escolha os XML de compra, informe a margem e confira os itens. Quem pode movimentar estoque pode incluir as entradas dos itens válidos.",
        ],
        notes: [
          "Só o responsável cadastra e edita produtos. O custo só o responsável vê.",
          "O estoque não muda na edição do produto, só na tela de Estoque.",
          "Só dá para excluir um produto nunca utilizado.",
        ],
        links: [{ href: "/loja/produtos", label: "Produtos e planos", access: "todos" }, { href: "/loja/produtos/novo", label: "Novo produto ou serviço" }, { href: "/loja/produtos/precos", label: "Ajustar preços em lote" }, { href: "/loja/produtos/importar", label: "Importar produtos" }, { href: "/loja/produtos/importar/nfe", label: "Importar NF-e" }],
        related: ["estoque", "etiquetas"],
      },
      {
        slug: "estoque",
        title: "Movimentar o estoque",
        summary: "Entradas, devoluções, ajustes e perdas, com histórico e estorno.",
        access: "vender",
        keywords: "estoque reposição entrada perda ajuste estornar",
        steps: [
          "Abra Produtos › Estoque.",
          "Em Precisam de reposição, use +1, +5, +10 ou Outra quantidade.",
          "Ou toque em Lançar movimentação, escolha Produto, Motivo e Quantidade e toque em Registrar movimentação.",
          "Errou? No histórico, use Estornar movimentação e informe o motivo.",
        ],
        notes: ["O saldo nunca fica negativo. Movimentações ligadas a vendas não podem ser estornadas."],
        links: [{ href: "/loja/produtos/estoque", label: "Estoque" }],
        related: ["cadastrar-produto"],
      },
      {
        slug: "etiquetas",
        title: "Imprimir etiquetas e cartazes de preço",
        summary: "Etiquetas com o preço parcelado e o link do simulador público da loja.",
        access: "todos",
        keywords: "etiqueta cartaz preço imprimir simulador público",
        steps: [
          "Abra Divulgação › Etiquetas e cartazes.",
          "Escolha o produto ou preencha à mão e toque em Adicionar etiqueta.",
          "Confira e toque em Imprimir. Para uma por folha, marque Cartaz grande.",
          "Em Simulador público da loja, use Copiar link do simulador para o cliente simular sozinho.",
        ],
        notes: ["Até 24 etiquetas por vez. A etiqueta informa que o crediário é sujeito a análise."],
        links: [{ href: "/loja/etiquetas", label: "Etiquetas e cartazes" }],
        related: ["cadastrar-produto", "link-e-qr"],
      },
    ],
  },
  {
    id: "financeiro",
    title: "Financeiro",
    summary: "Antecipações das vendas, movimento do dia, saúde da carteira e mensalidade.",
    guides: [
      {
        slug: "visao-financeira",
        title: "Abrir a visão financeira da unidade",
        summary: "Confira antecipações, movimento do dia e ferramentas da unidade em um só lugar.",
        access: "financeiro",
        keywords: "financeiro visão financeira antecipações caixa mensalidade pendências",
        steps: [
          "Abra Financeiro › Visão financeira. No celular, acesse pelo menu Mais.",
          "Veja a posição das antecipações em aprovação, em envio ou revisão. O valor creditado aqui soma o histórico.",
          "Em Movimento do período, escolha as datas para comparar o total com o intervalo imediatamente anterior da mesma duração.",
          "Abra o caixa do último dia ou use Ferramentas financeiras para conferir antecipações, mensalidade, relatórios e atrasos.",
        ],
        notes: ["O mês atual é exibido inicialmente. Quando o período inclui hoje, os valores de hoje ainda são parciais."],
        links: [{ href: "/loja/financeiro", label: "Visão financeira" }],
        related: ["projecao-de-caixa", "metas-da-unidade", "recebimentos", "movimento-do-dia", "saude-da-carteira"],
      },
      {
        slug: "metas-da-unidade",
        title: "Acompanhar as metas da unidade",
        summary: "Veja as metas mensais de vendas e aprovação e compare com o resultado da unidade.",
        access: "financeiro",
        keywords: "meta unidade mês competência aprovação venda valor resultado",
        steps: [
          "Em Financeiro, abra Metas da unidade e escolha o mês.",
          "Compare as vendas no crediário e a taxa de aprovação com suas respectivas metas.",
          "Se você é responsável, abra Editar metas para ajustar o mês atual ou um mês futuro.",
        ],
        notes: ["A taxa usa decisões finais registradas na competência. O campo em branco retira apenas a meta correspondente."],
        links: [{ href: "/loja/financeiro/metas", label: "Metas da unidade" }],
        related: ["visao-financeira", "saude-da-carteira"],
      },
      {
        slug: "projecao-de-caixa",
        title: "Consultar a projeção de caixa",
        summary: "Veja antecipações previstas, mensalidades e recargas Pix de consultas por dia ou semana.",
        access: "financeiro",
        keywords: "projeção caixa previsão semana antecipações mensalidade recarga consultas",
        steps: [
          "Em Financeiro, escolha Projeção de caixa e selecione o período.",
          "Use Por dia ou Por semana. Compare antecipações previstas com cobranças abertas e mensalidades estimadas.",
          "Veja as antecipações sem previsão futura e as cobranças já vencidas abaixo da projeção.",
        ],
        notes: ["Recargas Pix de consultas são opcionais. A data na tabela é a validade do Pix.", "Confirme os créditos no extrato e as cobranças definitivas em Mensalidade."],
        links: [{ href: "/loja/financeiro/projecao", label: "Projeção de caixa" }],
        related: ["recebimentos", "mensalidade"],
      },
      {
        slug: "recebimentos",
        title: "Acompanhar as antecipações",
        summary: "Veja quanto a loja vai receber de cada venda, o que já foi enviado e exporte o extrato.",
        access: "financeiro",
        keywords: "repasse repasses antecipação antecipações pagamento à loja receber pix ofx csv extrato comissão",
        steps: [
          "Abra Antecipações no Financeiro. Depois de registrar a entrega, você também pode acessar o andamento pela solicitação.",
          "Confira os valores em aprovação, em envio, em revisão e confirmados. Use Conta de recebimento para conferir o destino.",
          "Use os atalhos Todos, Este mês, Mês passado ou Aguardando envio, ou filtre por Cliente, CPF ou protocolo, Situação, Origem e datas e toque em Filtrar.",
          "Abra um item para conferir o valor bruto da venda, a comissão, o valor líquido da loja e a situação do envio.",
          "Escolha data de geração ou do crédito e use Atrasadas para conferir a diferença entre a previsão e a confirmação.",
          "Em Exportar extrato, baixe CSV com o recorte aplicado ou OFX com os créditos confirmados no recorte.",
        ],
        notes: [
          "A loja recebe o valor da venda menos a comissão, de uma vez, por Pix, em até 24 h. A CredMaisPay fica com o acréscimo das parcelas e cobra o cliente.",
          "Situações: Em aprovação pela CredMaisPay, Pendente, Enviando para sua conta, Enviado, Cancelado e Em revisão.",
          "Sem a chave Pix da loja cadastrada aparece “Falta a conta de recebimento da loja”: envie a chave pelo suporte. Sem ela nada é enviado.",
          "Para trocar uma chave existente, o responsável abre Conta Pix de recebimento. A troca exige dois avais e pode ser contestada em pelo menos 24 horas. Filiais que recebem pela matriz pedem a troca na unidade matriz.",
        ],
        links: [{ href: "/loja/repasses", label: "Antecipações" }, { href: "/loja/repasses/conta", label: "Conta Pix de recebimento" }, { href: "/loja/repasses/exportar", label: "Exportar CSV" }, { href: "/loja/repasses/ofx", label: "Extrato OFX" }],
        related: ["movimento-do-dia", "abrir-chamado"],
      },
      {
        slug: "movimento-do-dia",
        title: "Conferir o movimento do dia",
        summary: "Resumo de vendas, entradas, cancelamentos e antecipações de um dia, para imprimir ou baixar.",
        access: "financeiro",
        keywords: "caixa fechamento dia imprimir csv vendas por vendedor",
        steps: [
          "No menu, abra Dinheiro › Financeiro e escolha Movimento do dia.",
          "Escolha o dia com Dia anterior, Próximo dia, Ontem, Hoje ou a data e Consultar (datas futuras não valem).",
          "Leia Pago pelos clientes à CredMaisPay, Caixa do crediário, Recebimentos por forma, Antecipações para a loja e Vendas por vendedor.",
          "Em Exportar ou imprimir, use Baixar CSV deste dia ou Imprimir caixa.",
        ],
        notes: [
          "Os valores não são o caixa físico da loja: mostram o crediário. Vendas canceladas não entram em Vendas.",
        ],
        links: [{ href: "/loja/caixa", label: "Movimento do dia" }, { href: "/loja/caixa/exportar", label: "Baixar CSV de hoje" }],
        related: ["caixa-em-dinheiro", "recebimentos", "saude-da-carteira"],
      },
      {
        slug: "caixa-em-dinheiro",
        title: "Abrir e fechar o caixa em dinheiro",
        summary: "Conte o dinheiro do balcão, registre movimentos e confira o saldo no fechamento.",
        access: "financeiro",
        keywords: "caixa dinheiro abertura fechamento saída despesa sangria suprimento",
        steps: [
          "Em Movimento do dia, abra Caixa em dinheiro e informe o valor inicial da gaveta.",
          "Registre saídas, sangrias e suprimentos com motivo. Vendas pagas em dinheiro durante a abertura entram no saldo automaticamente.",
          "Conte o dinheiro, abra Conferir e fechar e informe o valor contado. Se houver diferença, registre o motivo.",
          "No Histórico do caixa, escolha o período. Quem tem permissão de exportação pode baixar o CSV.",
        ],
        notes: ["O saldo esperado soma o valor inicial e as vendas em dinheiro da sessão, com os suprimentos, as saídas e as sangrias registrados."],
        links: [{ href: "/loja/caixa/operacao", label: "Caixa em dinheiro" }],
        related: ["movimento-do-dia"],
      },
      {
        slug: "saude-da-carteira",
        title: "Ler a saúde da carteira",
        summary: "Relatório de vendas, aprovação, inadimplência e conversão de fichas em vendas.",
        access: "financeiro",
        keywords: "relatório relatorios inadimplência atraso aprovação conversão segmento",
        steps: [
          "No menu, abra Dinheiro › Financeiro e escolha Saúde da carteira.",
          "Escolha um atalho ou informe as datas inicial e final do relatório.",
          "Compare as vendas e a aprovação com o período anterior. Em Detalhes das vendas, veja os recortes de segmento, produto e vendedor que seu acesso permite.",
          "Em Carteira hoje, toque em Ver clientes em atraso para abrir a lista de clientes filtrada.",
          "Abra Histórico mensal da inadimplência para ver as posições capturadas e a data de cada registro.",
          "Use Exportar para baixar o CSV do relatório se seu perfil tiver permissão.",
        ],
        notes: [
          "Inadimplência é o valor em atraso dividido pelo valor em aberto; acima de 10% aparece em vermelho.",
          "Carteira hoje não depende do período escolhido. A tela é só de leitura.",
        ],
        links: [{ href: "/loja/relatorios", label: "Saúde da carteira" }, { href: "/loja/clientes?filtro=atraso", label: "Clientes em atraso", access: "todos" }],
        related: ["metas-e-ranking", "cobrancas-da-carteira"],
      },
      {
        slug: "mensalidade",
        title: "Pagar a adesão e a mensalidade",
        summary: "Período grátis, taxa de adesão, mensalidade e o que acontece se não pagar.",
        access: "financeiro",
        keywords: "mensalidade adesão taxa bloqueio bloqueada pix boleto plano",
        steps: [
          "Em Dinheiro, abra Mensalidade. Se você tiver acesso ao Financeiro, Mensalidade fica entre as abas dessa área.",
          "Confira o período grátis e as cobranças: Taxa de adesão e Mensalidade de cada mês.",
          "Toque em Pagar com Pix (ou Gerar novo Pix) e pague pelo QR ou por Copiar código Pix. Se houver boleto, use Abrir boleto.",
          "Depois da confirmação do pagamento a cobrança passa para Paga.",
        ],
        notes: [
          "Situações: Em aberto, Em atraso, Paga e Cancelada.",
          "Sem o pagamento da adesão, a loja é bloqueada na data informada na tela. Bloqueada, só abrem Mensalidade, Suporte, Minha conta, Notificações e Como funciona.",
          "O desbloqueio é automático quando o pagamento é confirmado.",
        ],
        links: [{ href: "/loja/mensalidade", label: "Mensalidade" }],
        related: ["abrir-chamado"],
      },
      {
        slug: "metas-e-ranking",
        title: "Definir metas e ver o ranking",
        summary: "Meta mensal da loja e de cada pessoa, pódio e ranking da equipe.",
        access: "responsavel",
        keywords: "desempenho meta metas ranking vendedor pódio",
        steps: [
          "Use o botão Metas e ranking deste guia para abrir a tela de desempenho.",
          "Escolha o período e veja o Pódio do período e o Ranking da equipe; busque por Nome ou e-mail e ordene.",
          "Em Metas do mês, use Definir meta mensal ou Editar meta mensal, informe o valor e toque em Salvar meta.",
          "Para tirar uma meta, use Remover meta mensal e confirme.",
        ],
        notes: [
          "As metas valem para o mês atual; Loja (total) é a meta da loja inteira.",
          "Meta individual só para pessoas ativas, e o valor precisa ser maior que zero.",
        ],
        links: [{ href: "/loja/desempenho", label: "Metas e ranking" }],
        related: ["convidar-funcionario", "tela-da-tv"],
      },
    ],
  },
  {
    id: "equipe",
    title: "Equipe e acessos",
    summary: "Convites, perfis de acesso e o que cada pessoa vê.",
    guides: [
      {
        slug: "perfis-de-acesso",
        title: "Entender os perfis de acesso",
        summary: "Responsável, gerente, vendedor e caixa: o que cada um pode fazer no painel.",
        access: "todos",
        keywords: "permissão permissões perfil gerente vendedor caixa responsável funcionário ajuste ajustes cancelar consulta clientes estoque etiquetas",
        steps: [
          "O responsável da loja é definido pela CredMaisPay e pode fazer tudo.",
          "Gerente (vende e vê o financeiro): vendas e telas do Financeiro.",
          "Vendedor (só vendas): consulta, solicitações, clientes e vendas; não vê antecipações nem recebimentos.",
          "Caixa (só financeiro): Recebimentos, Movimento do dia, relatórios e mensalidade; não abre novas solicitações.",
          "O perfil é o ponto de partida. O responsável pode ligar ou desligar permissões de cada pessoa: Vender, Financeiro, Ações sensíveis de venda (cancelar, concluir venda e cobrar a entrada), Consultas de crédito, Clientes (editar, importar e exportar) e Estoque e etiquetas.",
          "Ações sensíveis, consultas, clientes e estoque vêm ligadas em todos os perfis e valem junto com Vender ou Financeiro: desligar tira a ação, ligar não libera o que o perfil não alcança.",
          "Equipe, metas, cadastro de produtos e alteração dos dados da loja são só do responsável.",
        ],
        notes: [
          "O menu mostra só o que o seu acesso permite, e cada tela e o banco de dados conferem de novo.",
          "Se uma tela ou um botão não aparecer, peça ao responsável para ajustar seu perfil ou suas permissões.",
        ],
        links: [{ href: "/loja/equipe", label: "Equipe", access: "responsavel" }, { href: "/loja/conta", label: "Minha conta" }],
        related: ["convidar-funcionario", "verificacao-duas-etapas"],
      },
      {
        slug: "convidar-funcionario",
        title: "Convidar e gerenciar funcionários",
        summary: "Envie convites, troque o perfil, ajuste permissões, desative e encerre sessões.",
        access: "responsavel",
        keywords: "equipe convite funcionário desativar reativar sessão perfil permissões ajustes padrão",
        steps: [
          "Abra Equipe no menu Loja e toque em Convidar funcionário.",
          "Preencha Nome, E-mail do funcionário e O que a pessoa pode fazer, e toque em Enviar convite.",
          "Acompanhe em Convites pendentes; use Reenviar convite se precisar.",
          "Em cada pessoa, use Editar nome e perfil (Salvar perfil, Salvar nome), Encerrar sessões, Desativar ou Reativar.",
          "Em Permissões, marque ou desmarque cada item e toque em Salvar permissões. Itens que diferem do perfil aparecem como ajuste; Voltar ao padrão do perfil apaga os ajustes.",
          "Em O que os funcionários veem, escolha Limitar aos próprios cadastros ou Mostrar todos os cadastros.",
        ],
        notes: [
          "Cada e-mail entra uma vez por loja. Você não altera o próprio perfil nem as próprias permissões, nem se desativa.",
          "Trocar o perfil mantém os ajustes já feitos. Toda mudança de permissão fica registrada na auditoria.",
          "O responsável sempre vê todos os cadastros.",
        ],
        links: [{ href: "/loja/equipe", label: "Equipe" }],
        related: ["perfis-de-acesso", "metas-e-ranking"],
      },
      {
        slug: "mural-da-equipe",
        title: "Deixar recados no mural da equipe",
        summary: "Recados internos da loja, com avisos fixados no topo.",
        access: "todos",
        keywords: "mural recado aviso equipe fixar",
        steps: [
          "Use o botão Mural da equipe deste guia para abrir os recados.",
          "Toque em Escrever recado, digite a Mensagem para a equipe (até 1.000 caracteres) e Publicar recado.",
          "Filtre por Todos os recados, Escritos por mim ou Fixados.",
          "Quem escreveu (ou o responsável) pode Editar recado ou Apagar recado.",
        ],
        notes: ["Só o responsável fixa ou desafixa recados no topo."],
        links: [{ href: "/loja/mural", label: "Mural da equipe" }],
        related: ["comunicados"],
      },
      {
        slug: "registro-de-atividades",
        title: "Consultar o registro de atividades",
        summary: "O que foi feito na loja: solicitações, vendas, pagamentos e mudanças na equipe.",
        access: "todos",
        keywords: "histórico auditoria atividades log quem fez",
        steps: [
          "Abra Mais › Atividades da loja.",
          "Filtre por Todos, Solicitações, Vendas e contratos, Pagamentos e repasses ou Loja e equipe.",
          "Use De e Até e toque em Aplicar datas.",
          "Toque em Abrir com o protocolo para ir à solicitação.",
        ],
        notes: [
          "Os horários são de Brasília. A abertura de documentos não aparece aqui.",
          "Só o responsável vê o e-mail de quem fez cada ação.",
        ],
        links: [{ href: "/loja/historico", label: "Registro de atividades" }],
        related: ["perfis-de-acesso"],
      },
    ],
  },
  {
    id: "divulgacao",
    title: "Divulgação e materiais",
    summary: "Link e QR da ficha online, cartazes, materiais e etiquetas.",
    guides: [
      {
        slug: "link-e-qr",
        title: "Divulgar o link e o QR da ficha online",
        summary: "O cliente preenche a ficha pelo celular a partir do link ou do QR da loja.",
        access: "todos",
        keywords: "divulgação link qr cartaz whatsapp story post origem ref",
        steps: [
          "Abra Divulgação › Link e cartaz.",
          "Use Compartilhar no WhatsApp, Copiar link, Baixar QR code ou Copiar texto para Status.",
          "Em Link com origem, crie um link para cada vendedor ou rede social e veja de onde vêm as fichas.",
          "Em Story, post e links com origem, escreva a Frase de destaque e use Baixar story (1080×1920) ou Baixar post (1080×1080).",
          "Use Imprimir cartaz para o balcão e Ver como o cliente vê para conferir.",
        ],
        notes: [
          "A ficha recebida pelo link não é crédito aprovado: revise em Fichas online e abra a solicitação.",
          "A origem aceita até 40 caracteres: letras minúsculas, números, - e _.",
        ],
        links: [{ href: "/loja/divulgacao", label: "Link e cartaz" }, { href: "/loja/certificado", label: "Baixar certificado (PDF)" }],
        related: ["fichas-online", "materiais"],
      },
      {
        slug: "materiais",
        title: "Baixar materiais de divulgação",
        summary: "Posts, banners e cartazes prontos, com legenda para copiar.",
        access: "todos",
        keywords: "materiais banner post cartaz legenda",
        steps: [
          "Abra Divulgação › Materiais.",
          "Busque em Buscar material ou filtre por Grupo e Formato e toque em Aplicar filtros.",
          "Baixe o material e copie a legenda.",
          "Não achou o que precisa? Use Solicitar material.",
        ],
        notes: [],
        links: [{ href: "/loja/materiais", label: "Materiais" }],
        related: ["link-e-qr", "etiquetas"],
      },
    ],
  },
  {
    id: "comunicacao",
    title: "Avisos, avaliações e suporte",
    summary: "Notificações, comunicados da CredMaisPay, avaliações e chamados.",
    guides: [
      {
        slug: "notificacoes",
        title: "Usar as notificações",
        summary: "Avisos do sistema sobre solicitações, vendas e pagamentos.",
        access: "todos",
        keywords: "notificação aviso sino lida arquivar",
        steps: [
          "Abra Avisos no menu Minha loja e escolha Notificações.",
          "Alterne entre Ativas, Não lidas e Arquivadas e filtre por Tipo de aviso.",
          "Use Marcar como lida ou Arquivar notificação; selecione várias para Marcar seleção como lida ou Arquivar seleção.",
          "Em Preferências de avisos, escolha os canais disponíveis para esta unidade e salve. Os avisos continuam no painel.",
        ],
        notes: ["Para receber avisos no aparelho, ative as notificações em Minha conta, quando disponível."],
        links: [{ href: "/loja/notificacoes", label: "Notificações" }, { href: "/loja/notificacoes/preferencias", label: "Preferências de avisos" }],
        related: ["comunicados", "minha-conta"],
      },
      {
        slug: "comunicados",
        title: "Ler comunicados e novidades",
        summary: "Avisos da CredMaisPay para as lojas e a lista de recursos do painel.",
        access: "todos",
        keywords: "comunicado novidades o que mudou recursos aviso",
        steps: [
          "Abra Avisos no menu Minha loja e escolha Comunicados. Os comunicados ainda não lidos têm a marca Novo.",
          "Use Marcar como lido ou Marcar todos como lidos.",
          "Use o botão Recursos do painel deste guia para encontrar os guias de uso.",
        ],
        notes: [],
        links: [{ href: "/loja/comunicados", label: "Comunicados" }, { href: "/loja/novidades", label: "Recursos do painel" }],
        related: ["notificacoes"],
      },
      {
        slug: "avaliacoes",
        title: "Ver as avaliações dos clientes",
        summary: "Notas e comentários que os clientes deixaram para a loja.",
        access: "todos",
        keywords: "avaliação nota estrelas comentário",
        steps: [
          "Abra Mais › Avaliações.",
          "Veja a média e a distribuição em Notas dos clientes.",
          "Filtre por Nota, Somente com comentário e Mais recentes ou Mais antigas.",
        ],
        notes: ["A tela é só de leitura. Para tratar uma avaliação, use Preciso de ajuda."],
        links: [{ href: "/loja/avaliacoes", label: "Avaliações" }],
        related: ["abrir-chamado"],
      },
      {
        slug: "abrir-chamado",
        title: "Falar com a CredMaisPay (chamados)",
        summary: "Abra um chamado, responda, anexe arquivos e encerre quando resolver.",
        access: "todos",
        keywords: "suporte chamado ajuda atendimento ticket contato",
        steps: [
          "Use o botão Ajuda no painel e escolha Suporte.",
          "Use o assistente para dúvidas sobre o app. Para falar com a equipe, abra Novo chamado, escolha a categoria e descreva o que aconteceu.",
          "Abra a conversa em Em andamento para acompanhar o retorno, responder ou anexar um arquivo.",
          "Quando resolver, abra Gerenciar chamado e use Encerrar chamado. Uma nova resposta reabre a conversa.",
        ],
        notes: [
          "Se a equipe pedir alguma informação, a conversa mostra Precisamos da sua resposta.",
          "O suporte abre mesmo com a loja bloqueada pela mensalidade.",
          "Não envie senhas nem códigos de verificação pelo chamado.",
        ],
        links: [{ href: "/loja/suporte", label: "Falar com a CredMaisPay" }, { href: "/loja/suporte?novo=1#novo", label: "Novo chamado" }],
        related: ["central-de-ajuda"],
      },
      {
        slug: "central-de-ajuda",
        title: "Usar a central de ajuda e o treinamento",
        summary: "Como funciona, atalhos do balcão e o treinamento com quiz.",
        access: "todos",
        keywords: "ajuda como funciona treinamento quiz curso",
        steps: [
          "Use o botão Ajuda no painel para conferir as condições atuais da loja e buscar uma dúvida.",
          "Na central de ajuda, abra Treinamento e leia os três módulos: Como montar uma boa ficha, Concluir a venda e o contrato e Cobrança e atendimento.",
          "Responda o quiz de cada módulo e toque em Conferir respostas.",
        ],
        notes: [
          "O módulo só fica concluído com pelo menos 50% de acertos; o progresso é de cada pessoa.",
          "A comissão e as taxas da sua loja aparecem atualizadas em Como funciona.",
        ],
        links: [{ href: "/loja/ajuda", label: "Como funciona" }, { href: "/loja/treinamento", label: "Treinamento" }],
        related: ["abrir-chamado", "perfis-de-acesso"],
      },
    ],
  },
  {
    id: "seguranca",
    title: "Conta e segurança",
    summary: "Senha, verificação em duas etapas e filiais.",
    guides: [
      {
        slug: "verificacao-duas-etapas",
        title: "Ativar a verificação em duas etapas",
        summary: "Proteja seu acesso com um código do aplicativo autenticador, do WhatsApp ou do e-mail.",
        access: "todos",
        keywords: "2fa duas etapas segurança código autenticador whatsapp e-mail mfa",
        steps: [
          "Abra Minha conta: toque no seu nome no menu lateral.",
          "Para usar um aplicativo (Google Authenticator, Microsoft Authenticator ou Authy), toque em Ativar verificação em 2 etapas, leia o QR no aplicativo, digite o Código de 6 dígitos e toque em Confirmar e ativar.",
          "Para receber por mensagem, em Código por WhatsApp ou e-mail use Ativar código por mensagem, informe o Celular com DDD, escolha o canal e toque em Enviar código; digite o código recebido.",
          "Nos próximos acessos, depois da senha, digite o código e toque em Verificar e entrar.",
        ],
        notes: [
          "Cada pessoa da equipe deve ter o próprio acesso. Não compartilhe senha nem código.",
          "A verificação é recomendada para a loja, não obrigatória.",
        ],
        links: [{ href: "/loja/conta", label: "Minha conta" }],
        related: ["minha-conta", "perfis-de-acesso"],
      },
      {
        slug: "minha-conta",
        title: "Trocar senha, e-mail e loja",
        summary: "Dados de acesso, senha e troca entre filiais.",
        access: "todos",
        keywords: "senha e-mail conta filial loja trocar push",
        steps: [
          "Abra Minha conta.",
          "Em Dados de acesso, peça a troca de e-mail; em Trocar senha, crie uma senha com pelo menos 12 caracteres.",
          "Se você trabalha em mais de uma filial, em Suas lojas toque em Usar esta loja.",
        ],
        notes: ["Minha conta abre mesmo com a loja bloqueada pela mensalidade."],
        links: [{ href: "/loja/conta", label: "Minha conta" }],
        related: ["verificacao-duas-etapas"],
      },
      {
        slug: "contratos-da-loja",
        title: "Conferir e aceitar o contrato da loja",
        summary: "Contrato vigente, condições comerciais e comprovante de aceite da unidade.",
        access: "responsavel",
        keywords: "credenciamento contrato anexos vigencia aceite whatsapp email pdf",
        steps: [
          "Na unidade participante do piloto, abra Minha conta e toque em Contratos da loja.",
          "Envie o documento de representação para conferência. Quando a oferta aparecer, leia o contrato e as condições comerciais, confirme a declaração de poderes e peça os dois códigos.",
          "Informe os códigos que chegaram por WhatsApp e e-mail. Depois, baixe o PDF nos aceites recentes.",
          "Se houver aviso de alteração, compare a versão aceita com a próxima. Após os avisos, assine a próxima versão assim que ela estiver disponível ou envie um pedido de encerramento.",
        ],
        notes: [
          "Quando a nova versão passa a valer para a unidade, é preciso aceitá-la para enviar novas solicitações. As vendas anteriores continuam no painel.",
          "Acompanhe a conferência do pedido de encerramento na mesma página. Na aba da Matriz, a pessoa que administra a rede pode consultar os aceites das filiais.",
        ],
        links: [{ href: "/loja/contratos", label: "Contratos da loja", access: "responsavel" }],
      },
    ],
  },
  {
    id: "perguntas",
    title: "Perguntas frequentes",
    summary: "Respostas curtas para as dúvidas mais comuns do balcão.",
    guides: [
      {
        slug: "quem-decide",
        title: "Quem aprova ou recusa o crédito?",
        summary: "A CredMaisPay. A loja envia, acompanha e responde aos pedidos da análise.",
        access: "todos",
        keywords: "aprovação recusa decisão analista ia pontuação",
        steps: [
          "A loja envia a solicitação com os documentos.",
          "A CredMaisPay analisa e a resposta aparece em Solicitações.",
          "Se a análise pedir informações, a solicitação fica em Falta informação (sua vez) até a loja responder.",
        ],
        notes: [
          "Recusa é sempre de uma pessoa da análise. Simulação, consulta de CPF, consulta de crédito e conferência automática de documentos só apoiam: não recusam nem bloqueiam ninguém.",
          "Recusada? A loja pode fazer uma nova solicitação com ajustes, que passa por nova análise.",
        ],
        links: [{ href: "/loja/solicitacoes", label: "Solicitações" }],
        related: ["acompanhar-solicitacao", "visao-geral"],
      },
      {
        slug: "cliente-quer-pagar-na-loja",
        title: "O cliente quer pagar a parcela na loja. E agora?",
        summary: "A loja não recebe parcelas: oriente o pagamento pelos canais da CredMaisPay.",
        access: "todos",
        keywords: "pagar parcela loja caixa boleto app acordo",
        steps: [
          "Explique que as parcelas são pagas à CredMaisPay.",
          "Oriente a pagar pelo app do cliente ou pelo boleto do carnê.",
          "Se estiver com dificuldade, oriente a pedir um acordo à CredMaisPay.",
        ],
        notes: ["Nunca emita boletos próprios nem receba parcelas no caixa: só os boletos da CredMaisPay valem."],
        links: [{ href: "/loja/cobrancas", label: "Clientes em atraso" }],
        related: ["cobrancas-da-carteira", "resumo-e-carne"],
      },
      {
        slug: "quando-recebo",
        title: "Quando a loja recebe pela venda?",
        summary: "Depois de concluída a venda, por Pix, em até 24 horas.",
        access: "financeiro",
        keywords: "quando recebo repasse antecipação pix comissão prazo",
        steps: [
          "Conclua a venda (confirmação, aceite do contrato e entrada).",
          "A antecipação aparece em Recebimentos e passa por Em aprovação pela CredMaisPay até Enviado.",
          "O valor é o da venda menos a comissão, de uma vez, na chave Pix cadastrada da loja.",
        ],
        notes: ["Sem chave Pix cadastrada a loja não recebe: envie a chave pelo suporte."],
        links: [{ href: "/loja/repasses", label: "Antecipações" }],
        related: ["recebimentos", "concluir-venda"],
      },
      {
        slug: "tela-nao-abre",
        title: "Uma tela não abre ou sumiu do menu",
        summary: "Pode ser o seu perfil de acesso ou a loja bloqueada pela mensalidade.",
        access: "todos",
        keywords: "permissão bloqueado acesso limitado sumiu não abre",
        steps: [
          "Se aparecer “Seu perfil não tem acesso a essa área”, peça ao responsável da loja para revisar seu perfil.",
          "Se o menu mostrar só Mensalidade e Suporte, a loja está com acesso limitado: pague a adesão em Mensalidade.",
          "Se o problema continuar, abra um chamado.",
        ],
        notes: [],
        links: [{ href: "/loja/mensalidade", label: "Mensalidade", access: "financeiro" }, { href: "/loja/suporte?novo=1#novo", label: "Abrir chamado" }],
        related: ["perfis-de-acesso", "mensalidade"],
      },
    ],
  },
];

export const TUTORIAL_GUIDES: TutorialGuide[] = TUTORIAL_SECTIONS.flatMap(section => section.guides);

/** Path for a new store, in order. */
export const START_HERE: string[] = ["visao-geral", "perfis-de-acesso", "verificacao-duas-etapas", "dados-da-loja", "consultar-cpf", "nova-solicitacao", "acompanhar-solicitacao", "concluir-venda", "recebimentos"];

export function findGuide(slug: string) {
  return TUTORIAL_GUIDES.find(guide => guide.slug === slug);
}

export function sectionOf(slug: string) {
  return TUTORIAL_SECTIONS.find(section => section.guides.some(guide => guide.slug === slug));
}

const pathOf = (href: string) => href.split(/[?#]/)[0].replace(/(.)\/+$/, "$1");

/**
 * Guide for the store screen at `path` (the floating help button): first a guide whose main link opens that screen,
 * then any guide linking to it, then the same for each parent screen (/loja/clientes/123 uses /loja/clientes).
 * Undefined when nothing matches: the caller opens the tutorial index. Only the home matches /loja itself.
 */
export function guideForPath(path: string) {
  const match = (at: string) => TUTORIAL_GUIDES.find(guide => pathOf(guide.links[0].href) === at) ?? TUTORIAL_GUIDES.find(guide => guide.links.some(link => pathOf(link.href) === at));
  const clean = pathOf(path);
  if (clean === "/loja") return match(clean);
  for (let at = clean; at.startsWith("/loja/"); at = at.slice(0, at.lastIndexOf("/"))) {
    const guide = match(at);
    if (guide) return guide;
  }
  return undefined;
}

const fold = (text: string) => text.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Every word of the search must appear in the guide (title, summary, steps, notes, keywords), ignoring accents. */
export function guideMatches(guide: TutorialGuide, term: string) {
  const words = fold(term).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = fold([guide.title, guide.summary, guide.keywords ?? "", ...guide.steps, ...guide.notes].join(" "));
  return words.every(word => text.includes(word));
}
