/** The assistant selects a verified guide. Only its identifier and fixed vocabulary can leave the app. */
export const HELP_GUIDES = {
  solicitacoes: {
    category: "solicitacao", capability: "sales", clues: ["ficha", "solicitacao", "solicitacoes", "analise", "protocolos", "protocolo", "proposta"],
    title: "Enviar e acompanhar uma solicitação",
    answer: "Abra Solicitações para enviar uma ficha ou acompanhar um protocolo existente. Na ficha, confira os documentos e a situação atual. Se houver uma pendência, abra o protocolo para ver o que precisa ser enviado.",
    href: "/loja/solicitacoes",
  },
  documentos: {
    category: "documentos", capability: "sales", clues: ["documento", "documentos", "extrato", "extratos", "identidade", "renda", "comprovante de endereco"],
    title: "Documentos da ficha",
    answer: "Abra a ficha para conferir quais documentos ela pede. Envie cada arquivo no campo correspondente. Quando a equipe pedir substituição, use a pendência indicada na própria solicitação.",
    href: "/loja/solicitacoes",
  },
  simulacao: {
    category: "vendas", capability: "sales", clues: ["simular", "simulacao", "simulador", "calcular parcelas"],
    title: "Simular uma compra",
    answer: "Abra o Simulador, informe o valor da compra e confira as parcelas com o cliente. Para solicitar crédito, envie a ficha para análise.",
    href: "/loja/simulador",
  },
  aprovacoes: {
    category: "solicitacao", capability: "sales", clues: ["aprovacao", "aprovada", "aprovado", "validade", "credito"],
    title: "Aprovação e acompanhamento do crédito",
    answer: "A equipe analisa a solicitação no próprio sistema. Abra o protocolo para acompanhar a situação, consultar pendências e conferir a validade ou as condições da aprovação.",
    href: "/loja/solicitacoes",
  },
  vendas: {
    category: "vendas", capability: "sales", clues: ["venda", "vendas", "entregar", "entrega", "balcao", "concluir compra", "entrada"],
    title: "Venda, entrada e entrega",
    answer: "Abra a venda para conferir a etapa atual. O painel indica se falta o aceite do contrato, a confirmação da entrada ou o registro da entrega. Use a situação exibida no registro antes de entregar.",
    href: "/loja/solicitacoes?filtro=vendidas",
  },
  contrato: {
    category: "contrato", capability: "sales", clues: ["contrato", "contratos", "assinatura", "assinar", "aceite", "termo"],
    title: "Aceite do contrato",
    answer: "Abra a venda ou a solicitação e siga a etapa do contrato. O cliente confere e aceita o documento no fluxo que o sistema apresenta. A situação do aceite fica no registro.",
    href: "/loja/solicitacoes",
  },
  repasses: {
    category: "repasse", capability: "finance", clues: ["repasse", "repasses", "recebimento", "recebimentos", "liquido", "comissao"],
    title: "Consultar o registro de recebimento",
    answer: "Abra Antecipações, selecione o período e procure o registro pelo protocolo ou cliente. Confira a situação, o valor líquido e a data de conclusão. Quando precisar de conferência da equipe, use Pedir ajuda na linha do registro.",
    href: "/loja/repasses",
  },
  antecipacao: {
    category: "antecipacao", capability: "finance", clues: ["antecipar", "antecipacao", "antecipacoes"],
    title: "Acompanhar uma antecipação",
    answer: "Abra Antecipações e consulte o registro. A linha do item indica a etapa atual e permite abrir um chamado com a antecipação já vinculada.",
    href: "/loja/repasses",
  },
  mensalidade: {
    category: "mensalidade", capability: "finance", clues: ["mensalidade", "mensalidades", "adesao", "fatura", "plano"],
    title: "Cobranças da loja",
    answer: "Abra Mensalidade para ver o valor, o vencimento, o histórico e as formas de pagamento disponíveis para sua loja. Use Pedir ajuda na cobrança que precisa ser conferida.",
    href: "/loja/mensalidade",
  },
  cobranca: {
    category: "cobranca", clues: ["boleto", "boletos", "segunda via", "pix", "parcela", "parcelas", "pagamento", "pagar", "cobranca", "cobrancas"],
    title: "Pagamentos do cliente",
    answer: "Oriente o cliente a abrir Pagamentos no Portal do Cliente. Lá ele consulta as parcelas e usa o Pix ou boleto exibido para a cobrança. Questões sobre uma baixa, cobrança duplicada ou pagamento específico exigem conferência do registro.",
    href: "/loja/ajuda",
  },
  conta: {
    category: "acesso", clues: ["acesso", "senha", "senhas", "login", "entrar", "autenticacao", "codigo", "duas etapas", "verificacao"],
    title: "Acesso e segurança",
    answer: "Abra Minha conta para conferir seu perfil e a verificação em duas etapas. Para senha esquecida, use a recuperação na página de entrada. Cada pessoa deve usar seu próprio acesso.",
    href: "/loja/conta",
  },
  unidades: {
    category: "cadastro", clues: ["unidade", "unidades", "filial", "filiais", "matriz", "trocar de loja", "trocar de unidade"],
    title: "Trocar a unidade ativa",
    answer: "Use o seletor de unidades do painel. Confira o nome da unidade ativa ao abrir vendas, repasses ou chamados. Se uma filial que deveria estar disponível não aparecer, solicite a revisão do acesso.",
    href: "/loja/conta",
  },
  equipe: {
    category: "acesso", clues: ["equipe", "funcionario", "vendedor", "vendedora", "gerente", "permissao", "convite", "convidar"],
    title: "Acesso da equipe",
    answer: "O responsável da loja gerencia convites e permissões na área de equipe da unidade. Peça a ele para conferir o perfil do colaborador se algum recurso necessário estiver indisponível.",
    href: "/loja/ajuda",
  },
  fichas: {
    category: "solicitacao", capability: "sales", clues: ["ficha online", "ficha pelo link", "fichas online", "link da ficha"],
    title: "Fichas recebidas pelo link",
    answer: "A loja revisa o envio em Fichas online e completa as condições para encaminhar a solicitação. O operador também acompanha os envios pendentes em Crédito > Fichas online.",
    href: "/loja/fichas",
  },
  produtos: {
    category: "sistema", clues: ["produto", "produtos", "estoque", "inventario", "variacao", "catalogo"],
    title: "Produtos e estoque",
    answer: "Abra Produtos para consultar o catálogo da unidade. Em Estoque, confira os saldos e a variação do item antes de registrar uma movimentação. Se o menu estiver indisponível, peça ao responsável para conferir sua permissão.",
    href: "/loja/ajuda",
  },
  clientes: {
    category: "cadastro", clues: ["clientes", "cadastro do cliente", "recompra", "atualizar dados"],
    title: "Cadastro e acompanhamento de clientes",
    answer: "Use Clientes para localizar um cadastro da unidade e consultar as ações disponíveis para seu perfil. Uma nova compra passa pelo fluxo de análise do app.",
    href: "/loja/ajuda",
  },
  divulgacao: {
    category: "sistema", clues: ["divulgacao", "cartaz", "qr da loja", "marketing", "material", "materiais"],
    title: "Divulgação da loja",
    answer: "Abra Divulgação para copiar o link da unidade e acessar o QR. Consulte Materiais para ver o que a CredCompras disponibilizou.",
    href: "/loja/divulgacao",
  },
  rua: {
    category: "sistema", clues: ["equipe de rua", "vendedor externo", "captacao", "oportunidade", "agenda de rua"],
    title: "Equipe de rua",
    answer: "O painel de rua usa um acesso próprio. A equipe registra contatos, combina retornos e encaminha fichas pelo fluxo de oportunidades. Questões de acesso ou de uma ficha específica podem ser encaminhadas ao suporte.",
    href: "/loja/ajuda",
  },
  atendimento: {
    category: "sistema", clues: ["ticket", "tickets", "chamado", "chamados", "suporte", "anexo", "atendimento"],
    title: "Acompanhar um chamado",
    answer: "Abra Chamados de suporte e selecione a conversa. Responda ali se a equipe pedir algo. Para incluir um PDF ou imagem, use Anexar arquivo na conversa.",
    href: "/loja/suporte",
  },
  treinamento: {
    category: "sistema", clues: ["treinamento", "tutorial", "guia", "guias", "aprender"],
    title: "Aprender a usar o painel",
    answer: "O Tutorial reúne instruções por tela, com links para abrir o fluxo correspondente. A Central de ajuda também oferece busca por assunto.",
    href: "/loja/tutorial",
  },
};

const actionWords = ["como", "onde", "qual", "quais", "consultar", "enviar", "baixar", "cadastrar", "gerar", "mostrar", "acompanhar", "ver", "explica", "ajuda"];
const normalize = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const has = (text, phrase) => (" " + text + " ").includes(" " + phrase + " ");

/** @param {{finance?: boolean, sales?: boolean}} access */
function visibleHelpGuides(access) {
  return Object.entries(HELP_GUIDES).filter(([, guide]) =>
    !("capability" in guide) || (guide.capability === "finance" ? access.finance : access.sales));
}

/** @param {string | undefined} category */
export function supportGuideReplies(category) {
  return Object.entries(HELP_GUIDES).sort((a, b) => Number(b[1].category === category) - Number(a[1].category === category))
    .map(([key, guide]) => ({ id: "guide-" + key, title: guide.title, body: guide.answer }));
}

/** @param {string} path @param {{finance?: boolean, sales?: boolean}} access */
export function helpGuidesForPath(path, access) {
  return visibleHelpGuides(access).flatMap(([id, guide]) => path === guide.href || path.startsWith(guide.href + "/")
    ? [{ id, title: guide.title, answer: guide.answer }] : []);
}

/** @param {string} question @param {{finance?: boolean, sales?: boolean}} access */
export function prepareHelp(question, access = {}) {
  const text = normalize(question);
  const ranked = visibleHelpGuides(access)
    .map(([id, guide]) => ({ id, category: guide.category, matched: guide.clues.filter(clue => has(text, clue)) }))
    .filter(item => item.matched.length)
    .sort((a, b) => score(b.matched) - score(a.matched));
  const category = ranked[0]?.category ?? "outro";
  const clues = [...new Set([...actionWords.filter(word => has(text, word)), ...ranked.flatMap(item => item.matched)])].slice(0, 30);
  const human = /\b(falar com (um |uma |a |o )?(pessoa|humano|atendente|equipe)|atendimento humano|quero (um )?atendente|abrir (um )?chamado|quero (um )?chamado)\b/.test(text);
  const incident = /\b(nao (caiu|entrou|recebi|pagou|consigo|funciona|aparece|reconheco|compensou|baixou|carrega|chegou)|nao (foi|esta) (confirmado|aprovado|baixado|pago)|deu erro|erro ao|fora do ar|duplicad[oa]|fraude|golpe|cobranca indevida|foi recusad[oa]|por que .*recus|estorn[oa]|vazamento)\b/.test(text);
  return {
    clues, category,
    candidates: human || incident ? [] : ranked.slice(0, 6).map(item => item.id),
    reason: human ? "pedido" : incident ? "incidente" : "sem-guia",
    canUseTutorial: !human && !incident,
    best: ranked.length && (!ranked[1] || score(ranked[0].matched) > score(ranked[1].matched)) ? ranked[0].id : null,
  };
}

function score(clues) {
  return clues.reduce((sum, value) => sum + value.split(" ").length, 0);
}

/** @param {string|null} selected @param {ReturnType<typeof prepareHelp>} prepared @param {"ia"|"guias"} mode */
export function makeHelpReply(selected, prepared, mode) {
  if (selected && prepared.candidates.includes(selected) && Object.hasOwn(HELP_GUIDES, selected)) {
    const guide = HELP_GUIDES[/** @type {keyof typeof HELP_GUIDES} */ (selected)];
    return { kind: "answer", text: guide.answer, title: guide.title, href: guide.href, mode, category: guide.category };
  }
  const text = prepared.reason === "incidente" ? "Esse caso precisa de conferência da equipe. Se quiser, envie a descrição em um chamado para a CredCompras."
    : prepared.reason === "pedido" ? "Você pode enviar sua dúvida à equipe da CredCompras em um chamado."
    : "Não encontrei um guia que responda a isso com segurança. Você pode detalhar a dúvida ou enviar um chamado.";
  return { kind: "handoff", text, title: null, href: null, mode, category: prepared.category };
}

/** @param {string} question @param {{slug: string, title: string, keywords?: string}[]} guides */
export function prepareTutorialHelp(question, guides) {
  const text = normalize(question);
  const stop = new Set(["como", "credi", "credmais", "credmaispay", "crediario", "painel", "minha", "sobre", "ajuda", "acompanhar", "consultar", "confirmar", "cadastrar", "abrir", "conta", "app"]);
  const words = value => normalize(value).split(" ").filter(word => word.length >= 5 && !stop.has(word));
  const ranked = guides.map(guide => {
    const title = [...new Set(words(guide.title + " " + guide.slug.replace(/-/g, " ")))].filter(word => has(text, word));
    const extra = [...new Set(words(guide.keywords ?? ""))].filter(word => !title.includes(word) && has(text, word));
    return { id: guide.slug, title: guide.title, score: title.length * 3 + extra.length, clues: [...title, ...extra] };
  }).filter(guide => guide.score >= 3)
    .sort((left, right) => right.score - left.score).slice(0, 6);
  return {
    candidates: ranked.map(({ id, title }) => ({ id, title })),
    clues: [...new Set([...actionWords.filter(word => has(text, word)), ...ranked.flatMap(guide => guide.clues)])].slice(0, 30),
    best: ranked[0] && ranked[0].score > (ranked[1]?.score ?? 0) ? ranked[0].id : null,
  };
}
