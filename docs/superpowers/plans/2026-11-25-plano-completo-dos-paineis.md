# Plano de produto e interface dos painéis CredMaisPay

**Objetivo.** Dar a cada perfil um lugar previsível para trabalhar, com o que precisa de atenção na primeira tela e os recursos avançados no contexto da operação.

**Base.** Inventário do commit `c537d99`. O plano cobre as **218 rotas de página** do app, incluindo telas de detalhe, acesso, links e demonstrações. Endpoints, downloads e serviços aparecem quando sustentam uma tarefa visível. É uma proposta de produto e front-end para executar em entregas independentes.

**Referências.** [Produto e regras](../../../PRODUCT.md) · [Sistema de design](../../design/sistema-paineis.md) · [Catálogo visual](../../design/catalogo.html) · [Unidades e permissões](../../multiple-units.md) · [Visão e OCR](../../operacao-visao.md) · [Financeiro](../../audit/FINANCE-REDESIGN.md)

**Leitura do app atual.** Conferi os menus no código e percorri 11 páginas representativas em prévia local com dados fictícios. A fila do operador já destaca espera e prioridade. O Balcão já tem próximas ações, embora o tour cubra a primeira leitura. O resumo da rede já compara unidades. Pagamentos tem destino próprio no app do cliente. Rua já dá acesso direto à nova ficha. O plano aproveita esses acertos e detalha as demais páginas pelo inventário e pelas regras existentes.

- [Mapa e decisões comuns](#mapa-de-navegação)
- [Operador](#operador) · [Loja](#loja) · [Matriz e filiais](#matriz-e-filiais)
- [Cliente](#cliente) · [Rua](#rua) · [Links públicos e acesso](#links-públicos-e-acesso)
- [Sequência de entregas e aprovação](#sequência-de-entregas)

## Mapa de navegação

| Painel | Menu proposto | Onde entram os demais recursos |
| --- | --- | --- |
| **Operador** | Hoje · Crédito · Cobrança · Financeiro · Rede e vendas · Resultados · Ajustes | Abertura priorizada pelo papel. Analista vai à fila. Financeiro vai às exceções de conciliação. Administração começa em Hoje, com as pendências pelos responsáveis. Busca do painel encontra destinos autorizados e, em etapa posterior, registros com o mesmo escopo de acesso. |
| **Loja** | Balcão · Vendas · Clientes · Dinheiro · Minha loja | “Nova solicitação” aparece para quem pode criar. Menu móvel com Balcão, Vendas, Clientes e Mais, mantendo o destino ativo indicado. Catálogo, agenda, orçamento e pós-venda ficam em Vendas. A unidade ativa aparece no cabeçalho. |
| **Matriz e filiais** | Resumo · Solicitações · Financeiro · Equipe | Entrada “Unidades” no seletor para a pessoa autorizada. Dentro da visão consolidada, o cabeçalho mostra “Visão da rede”. “Abrir unidade” muda a aba para o contexto daquela unidade. |
| **Cliente** | Início · Pagamentos · Compras · Conta | O atalho para pagar fica na barra principal. Negociação e comprovantes aparecem em Pagamentos. Contrato, entrega e pós-venda aparecem na compra. Preferências, segurança e ajuda ficam em Conta. |
| **Rua** | Hoje · Contatos · Ganhos | Agenda entra em Hoje. Metas entram em Ganhos. “Nova ficha” é a ação principal do dia. Atalhos oficiais de contato aparecem dentro da oportunidade. |
| **Links públicos** | Jornada de uma tarefa por vez | Ficha, envio de documento, identidade, aceite e pagamento têm passos próprios. Cada link leva para a tarefa que o gerou e indica como retomar quando expirar. |

O menu leva à tarefa principal do módulo. Subtarefas comuns ficam como até quatro abas visíveis, com a atual sempre indicada. Opções raras entram no menu “Mais opções” ou nas ações do registro. Busca, submenu, atalhos e destino ativo partem da mesma definição de navegação do painel. A mudança de rótulo preserva endereços, links de e-mail, favoritos e filtros aceitos.

### Três níveis de leitura em cada tela

| Nível | O que aparece |
| --- | --- |
| **Ao abrir** | Título, escopo da tela, situação ou período e uma ação principal adequada ao papel. Uma lista de trabalho mostra as primeiras tarefas reais. Um relatório mostra o número que responde à pergunta da tela. |
| **Ao selecionar um item** | Ficha, conversa ou prévia com o contexto necessário para decidir. Estado, responsável, prazo ou valor recebem destaque quando ajudam a tomar a decisão. |
| **Ao pedir detalhes** | Histórico completo, exportação, filtros raros, ajustes, ações sensíveis e referência técnica. Ficam ao lado do registro ou do recorte a que pertencem. |

Cards servem para escolher onde agir. Tabelas servem para comparar. Listas no celular trazem rótulos nos campos decisivos e abrem o detalhe completo. Gráficos respondem a uma pergunta com período e unidade claros. Use Manrope, fundo claro neutro, tema escuro e alto contraste, conforme os tokens atuais. Reserve o gradiente animado para a família de telas de acesso. Nas telas operacionais, movimento acompanha foco, progresso e mudança de estado.

Na primeira linha da área de trabalho, coloque busca, recortes usados com frequência e contagem coerente com os filtros. Os demais filtros ficam em um painel que mostra quantos estão ativos e oferece “Limpar filtros”. Ordenação, busca, página, unidade e período voltam com a pessoa depois de abrir um registro. Busca e URL aceitam referências seguras e filtros autorizados. CPF, CNPJ, tokens e outros dados pessoais ficam fora de telemetria, URLs de filtros e nomes de arquivos exportados.

### Estados que fazem parte do desenho

| Estado | Comportamento e texto esperado |
| --- | --- |
| Carregando | Preserve o tamanho do cabeçalho, do total e da lista. Bloqueie só a ação que depende da resposta. |
| Vazio | Mostre o recorte. “Nenhuma solicitação a corrigir” permite voltar a todas. “Nenhum lançamento no período” permite mudar as datas. |
| Indisponível | Mantenha as outras seções utilizáveis. Informe qual fonte falhou e ofereça “Tentar novamente”. Totais indisponíveis aparecem como “Indisponível”. |
| Dados desatualizados | Identifique a hora da posição quando a fonte a fornece. Revalide antes de aprovar, cancelar, pagar, alterar permissão ou enviar valores. |
| Em andamento | Exiba o que já foi concluído, quem precisa agir, o passo seguinte e o protocolo quando existir. Depois da ação, direcione o foco para o resultado. |
| Sem acesso | Exiba apenas os destinos e recortes permitidos, inclusive em buscas, contagens, avisos, exportações e links diretos. A rota e a operação conferem o mesmo escopo no servidor e no banco. |
| Falha ao salvar ou enviar | Preserve campos válidos, aponte o primeiro erro e ofereça retomada segura. Depois de timeout em operação financeira, conferir o registro existente antes de tentar novamente. |
| Desativado ou bloqueado | Mostre motivo e ação de resolução aplicável. O bloqueio da unidade afeta o contexto daquela unidade. |

### Uma jornada da ficha ao recebimento

```mermaid
flowchart LR
  A["Ficha da loja ou do cliente"] --> B["Revisão de crédito pelo operador autorizado"]
  B -->|"Pedir complemento"| A
  B -->|"Aprovada"| C["Loja confere a venda e envia o link de aceite"]
  C --> D["Cliente apresenta RG ou CNH e captura a selfie"]
  D -->|"Evidência inconclusiva"| E["Revisão humana da identidade"]
  E --> D
  D -->|"Identidade confirmada"| F["Cliente confere o contrato e assina"]
  F --> G["Parcelas e carnê conforme disponibilidade"]
  F --> H["Entrada confirmada ou dispensada"]
  H --> I["Antecipação única aguardando autorização do financeiro"]
  I --> J["Transferência com confirmação do provedor"]
```

1. A **ficha inicial** mantém os documentos já exigidos pelo produto. A loja ou o cliente envia e recebe protocolo. A fila distingue balcão, link da loja e equipe de rua. Para B2B, identifique a empresa compradora, seu representante, o contato cadastrado e os documentos de poderes.
2. A **decisão humana** aparece com validade, condições aprovadas, trilha de evidências e autoria. O operador da CredMaisPay com a permissão correspondente registra a decisão. A loja vê “Aprovada” e a ação para concluir a venda ou enviar o link quando a venda estiver pronta. Cada tela mostra uma ação principal correspondente ao estado, inclusive quando falta complementar ou a aprovação expirou. O parecer da IA aparece como sugestão com fonte e trecho disponíveis para conferência.
3. O **envio do link** oferece WhatsApp e e-mail cadastrados, com destino mascarado, geração e status do envio. “Enviado” e “Entregue” dependem da evidência disponível para cada canal. Reenvio respeita as regras de validade e idempotência.
4. No **aceite**, o cliente vê primeiro os passos do processo e as condições da compra. O passo de RG ou CNH orienta enquadramento e legibilidade. A selfie é capturada em seguida. A proposta prevê OpenAI API para OCR do documento e UniFace no worker privado para comparação 1:1, conforme a decisão de produto. A habilitação depende de homologação técnica e da revisão de privacidade. A interface distingue falha temporária, nova captura e revisão humana. Confirmação 1:1, sinal antiapresentação e prova de vida têm validações próprias.
5. Ao **assinar**, vincule a evidência à venda e à versão do contrato. A confirmação mostra protocolo, data, acesso à via do contrato e o próximo passo de pagamento quando disponível. Uma falha na emissão do boleto depois do aceite mantém a assinatura acessível e oferece acompanhamento da emissão.
6. **Antecipação** aparece de forma independente na visão da loja e do financeiro. Mostre valor bruto, comissão, líquido e destino autorizado. Estado de entrada e contrato determina a liberação conforme a regra existente. Banco e provedor confirmam o envio efetivo. Cada venda gera uma antecipação, inclusive em pneus B2B.

O guia de operação documenta o worker atual com RapidOCR e comparação YuNet/SFace. OpenAI e UniFace são a evolução planejada para o aceite. O desenho da etapa e os estados de prova podem ser validados em prévia antes da troca do modelo. [Operação de visão](../../operacao-visao.md)

## Operador

O desktop oferece uma mesa de trabalho com área larga para tabelas e documentos. O celular mantém triagem, consulta e tarefas permitidas com a mesma nomenclatura. A barra fixa exibe o módulo atual e permite voltar à fila com o recorte preservado.

### Hoje, atendimento e suporte

Abra a caixa mostrando o que está comigo, o que aguarda responsável e o que venceu. Atendimento do cliente e suporte à loja têm origens, protocolos e permissões próprios.

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/operador` | Encaminhamento por papel ao destino de trabalho. | Administração abre Hoje com atalho à análise. Financeiro abre conciliação. Analista abre fila. Preserve parâmetros permitidos e favoritos. |
| `/operador/caixa` | Lista por urgência com fonte, assunto, prazo e responsável. | Recortes “Comigo”, “Sem responsável” e “Vencidas”. Cada item abre a tela de origem no estado correspondente. |
| `/operador/pendencias` | Quadro “A resolver”, “Aguardando retorno” e “Encerradas”, com prazo e origem. | Alternativa em lista no celular e ação por botão para atribuição permitida. Veja a causa do bloqueio dentro do registro. |
| `/operador/tarefas` | Agenda em Hoje, próximos dias e vencidas. | Adiar, marcar concluída e abrir o registro vinculado com o prazo original visível. |
| `/operador/atendimentos` | Lista de conversas, mensagem mais recente e tempo de espera. Conversa com o contexto do cliente autorizado. | Respostas prontas, rascunho de resposta, nota interna rotulada e anexos em zonas distintas. Preserve conversa e posição após atualização. |
| `/operador/suporte` | Chamados de loja por unidade, categoria, urgência e responsável. | Atribuição, busca por protocolo, filtro por rede ou unidade autorizada e acesso à base no contexto do chamado. |
| `/operador/suporte/[id]` | Protocolo, status e unidade no topo. Linha do tempo e resposta em evidência. | Alternância explícita entre resposta à loja e nota interna. Anexos privados, histórico de atribuição e reabertura visíveis segundo o perfil. |
| `/operador/notificacoes` | Avisos por tipo e lido, com horário e origem. | Abrir no registro e manter filtros. Separe aviso informativo de tarefa que requer ação. |
| `/operador/busca` | Busca agrupada por tipo de registro e seção do painel. | Atalho de teclado com destinos permitidos, pesquisa por loja ou referência autorizada e retorno ao recorte anterior. |
| `/operador/tv` | Volume da fila e tempo de espera com atualização discreta. | Tela de acompanhamento com identificadores públicos ou agregados. Evite dados pessoais e financeiros em monitor compartilhado. |

### Crédito

A fila serve para priorizar. A mesa serve para decidir. Em desktop, use fatos da ficha à esquerda, documento no centro e decisão à direita. No celular, abra documento e formulário em etapas de largura inteira, com voltar sem perder o que já foi preenchido.

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/operador/fila` | Tempo de espera, origem, prioridade, loja, responsável e próxima ação por ficha. | Filtros por “Balcão”, “Online”, “Rua”, “Empresa” e “Precisa de revisão”, conforme dados disponíveis. “Pegar próxima” usa a fila real. Meta da fila fica nas opções da gestão. |
| `/operador/solicitacoes` | Tabela paginada com status, canal, loja, valor e última atualização. | Recortes salvos por papel em etapa posterior, prévia autorizada, filtro mantido no retorno e exportação com o mesmo recorte. |
| `/operador/solicitacoes/[id]` | Identidade da pessoa ou empresa, trilha da ficha e estado atual. Ação principal fixa apenas para quem pode decidir. | Documento e fonte de cada campo, pendências com item exato, resumo do parecer da IA, histórico de versões e fila de identidade inconclusiva. Mostrar representante e evidência de poderes em B2B. |
| `/operador/analise` | Mesa de análise em sequência. Nome da tarefa e prazo permanecem visíveis ao trocar de documento. | Anexe a justificativa à decisão humana, abra o próximo caso somente após resultado confirmado e atualize a fila em caso de decisão simultânea. |
| `/operador/consultas` | Tipo de consulta, finalidade, custo e saldo ou limite aplicável antes de consultar. | Histórico e retorno para a ficha. Confirmação do valor e indicação de tentativa incerta. |
| `/operador/consultas/[id]` | Consulta, data, origem e resultado para quem tem autorização. | Mostrar referência da ficha e acesso ao documento protegido. Resultados de bureau permanecem fora dos dados enviados à IA. |
| `/operador/restricoes` | Lista de restrições com motivo, vigência, fonte e status. | Pesquisa por referência segura, histórico de alterações e confirmação ao aplicar ou remover. |
| `/operador/cpf/r/[ref]` | Ficha com CPF mascarado, status e vínculos que o papel pode abrir. | Referência curta na navegação, retorno à origem e acesso auditado a detalhes que exigem identificação completa. |
| `/operador/pre-aprovados` | Ofertas por validade, valor e origem, com rótulo de elegibilidade. | Filtros ativo/expirado/usado e abrir a solicitação dentro da regra aprovada. |

### Cobrança

A diária é uma lista de trabalho. A carteira explica onde há atraso e recuperação. A parcela identifica o instrumento e o pagamento. Acordos mantêm a relação com a compra original.

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/operador/cobranca-hoje` | Agenda por hora e atraso com faixa, canal permitido e último contato. | Abrir a parcela ou acordo, registrar resultado e indicar quando há comprovante em conferência ou contato inválido. |
| `/operador/vencidas` | Valor por faixa de atraso, data base e lista paginada de obrigações. | Cruzar filtros por loja, faixa e acordo. Abrir a lista por clique no total e manter regra de cálculo no detalhamento. |
| `/operador/cobrancas` | Parcelas e boletos por vencimento, forma de pagamento, status e referência. | Detalhe com emissão, entrada, comprovante, conciliação e recebimento parcial. Ação de cobrança respeita bloqueio por acordo ou conferência vigente. |
| `/operador/cobrancas/lote` | Seleção e revisão com quantidade, período, canal e exclusões explicadas. | Prévia do lote, confirmação em tela e relatório do que foi enviado, pulado ou falhou. Retomada apenas dos itens elegíveis. |
| `/operador/cobrancas/lembretes` | Régua em ordem de prazo, canal e situação recente das tentativas. | Prévia da mensagem e lista de falhas. Ajustes globais levam à configuração autorizada. |
| `/operador/renegociacoes/[id]` | Acordo com parcelas, situação e origem da dívida. | Resumo antes/depois com valores da mesma referência, histórico dos pagamentos e motivo de uma ação indisponível. |

### Financeiro

Apresente **confirmado**, **previsto**, **em conferência** e **indisponível** como estados escritos. Um valor sempre traz período e critério de inclusão. Um total abre os registros que o compõem.

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/operador/financeiro` | Exceções de hoje, antecipações aguardando autorização e transferências com falha. | Atalhos já filtrados para Conciliação, Antecipações, Tesouraria e Cobrança. Cada destaque mostra o dado que exige atenção. |
| `/operador/movimentacoes` | Extrato por data, origem, natureza e valor, com referência financeira. | Filtros de venda, período, loja e tipo. Abra a origem e exponha estorno e contestação como eventos rastreáveis. |
| `/operador/repasses` | Aguardando aprovação, autorizados, enviados, confirmados e em revisão, com destino mascarado. | Revisão da antecipação ou lote com valor bruto, comissão, líquido e identificador. Em timeout, confira o estado antes de permitir nova tentativa. |
| `/operador/conciliacao` | Lista de exceções e comparação sistema/provedor lado a lado. | Motivo legível, referência, origem, ação permitida e nota de revisão. Abra recibo ou divergência sem sair do contexto. |
| `/operador/fechamento` | Mês de referência no cabeçalho, resultado por bloco e data de atualização. | Clique no total abre composição por fonte, com diferenças sinalizadas. Exportação mantém o período e o critério exibidos. |
| `/operador/custos` | Custos por categoria e competência, com a origem de cada valor. | Mostrar o efeito em margem no mesmo período e abrir as movimentações correspondentes. |
| `/operador/tesouraria` | Posição do Asaas, data da última leitura e movimentos pertinentes. | Separar valor disponível no provedor dos recebíveis previstos. Em falha, manter alerta e recuperação na fonte afetada. |
| `/operador/mensalidades` | Unidade, vencimento, situação da cobrança e eventual bloqueio. | Filtros por rede, unidade e status. Abra a cobrança no contexto da unidade e indique próximo passo verificável. |

### Rede e vendas

Comece em Lojas ou Vendas conforme a tarefa. A ficha da loja tem áreas de Cadastro, Unidades, Recebimento e Histórico. Trate aprovação de cadastro, acesso, cobrança da mensalidade e prontidão para receber como situações independentes.

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/operador/lojas` | Lista com nome, segmento, rede ou unidade e pendência principal. | Filtros por segmento, rede e situação. Expanda as filiais sob a matriz com contagens e acesse a ficha da unidade escolhida. |
| `/operador/lojas/nova` | Assistente com segmento, dados da loja, responsável e revisão. | Ótica, oficina mecânica e loja de pneus têm campos comerciais pertinentes. Em pneus, mostre que a operação é B2B e indique como começa o cadastro da compradora. |
| `/operador/lojas/[id]` | Cabeçalho com a rede e unidade, situação operacional e próxima ação. | Linha do tempo de aprovações e alterações. Abra a relação matriz/filial e confira a conta de recebimento configurada. |
| `/operador/lojas/[id]/cadastro` | Dados cadastrais em leitura, com divergências e seções de edição autorizadas. | Mostre o valor atual e o proposto na revisão de campos sensíveis. Mantenha histórico e confirmação. |
| `/operador/lojas/cadastros` | Pendentes, concluídos e convites, por origem e validade. | Criar convite por segmento e unidade. Mostrar versão, validade, destino mascarado e envio verificável no detalhe do convite. |
| `/operador/lojas/cadastros/[id]` | Revisão lado a lado da ficha e dos anexos, com dados de vínculo proposto. | Decisão humana, devolução por campo, evidência de alteração e ativação somente após aprovação. |
| `/operador/prospeccao` | Carteira de oportunidades com responsável, etapa e próximo contato. | Importe para o cadastro somente os campos permitidos e preserve a origem do contato. |
| `/operador/vendas` | Compra, loja, data, valor e estado da venda. Filtros por etapa comercial. | Linha do tempo para aceite, entrega e ocorrências. Etiqueta B2B e CNPJ mascarado na lista. |
| `/operador/contratos` | Aguardando aceite, em revisão de identidade, aceitos e expirados, conforme o dado. | Abra o detalhe de envio, versão e evidência autorizada. “Abrir venda” e “Ver tentativa” preservam o recorte. |
| `/operador/cancelamentos` | Fila por motivo, prazo e etapa da venda. | Antes de decidir, exiba entrega, antecipação e regras aplicáveis. Confirme consequência e autoria. |
| `/operador/pos-venda` | Lista de ocorrências por loja, categoria, prazo e andamento. | Filtros para laboratório, retirada, entrega, troca e devolução. Histórico na venda ou na ocorrência. |
| `/operador/clientes` | Busca protegida com nome, contato mascarado e identificador de cadastro. | Permita abrir histórico e corrigir, de forma auditada, campos e contatos autorizados. |
| `/operador/clientes/[id]/editar` | Formulário com dados atuais e seções de identificação e contato. | Mostrar alterações antes de salvar. Oriente nova confirmação quando a ação exigir prova de contato. |
| `/operador/clientes/[id]/contatos` | Contatos, verificação, canal preferido e última alteração. | Marcar estado de verificado ou pendente e encaminhar à confirmação existente. Registre a origem da correção. |
| `/operador/contatos-invalidos` | Fila por canal, falha e último evento registrado. | “Corrigir contato” abre o cadastro certo. Reenvio depende da finalidade e do estado do contato. |
| `/operador/cadastros-parecidos` | Comparação lado a lado de possíveis duplicidades, com evidências. | Trate a comparação como revisão. Uma união efetiva exige regra própria, prévia de consequência e auditoria. |
| `/operador/comunicados` | Publicações às lojas com status e alcance selecionado. | Prévia para rede, segmento e unidade, conforme destinatários suportados. Mostre data e separação entre revisão e publicação. |
| `/operador/avisos-clientes` | Lista de avisos do app com público, período e prioridade. | Prévia em tamanho de celular, confirmação de público e checagem de conteúdo antes de publicar. |
| `/operador/rua` | Equipe, atividade e comissão por período. | Contexto por coordenador e vendedor, revisão de comissão permitida e volta ao recorte. |
| `/operador/indicacoes` | Origem, cliente ou loja indicados, estado e regra de elegibilidade. | Abra casos pendentes e explique a diferença entre indicação, elegibilidade e pagamento. |
| `/operador/demonstracao` | Link de demonstração, validade e painel de destino. | Copiar, conferir o aviso de demonstração e abrir a sessão fictícia permitida. |
| `/operador/materiais` | Biblioteca por uso, segmento e formato. | Prévia do arquivo e download original. Mostre versão e time responsável pela publicação, quando disponível. |

### Resultados

Cada relatório abre com período, recorte e uma pergunta. O gráfico principal tem tabela equivalente. Totais filtrados abrem a lista usada no cálculo. A exportação registra filtros, intervalo, fuso e disponibilidade.

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/operador/painel` | Carteira, vendas e desempenho do atendimento no período escolhido. | Compare períodos equivalentes e abra as origens dos números. Mostrar carga parcial separada por seção. |
| `/operador/relatorios` | Índice de perguntas financeiras e indicador principal do período. | “Quanto recebemos?”, “Qual margem?” e “De onde veio?” levam aos relatórios canônicos, com fonte identificada. |
| `/operador/safra` | Tabela de coortes com mês de origem e tempo decorrido. | Mostrar denominador, atraso e maturidade real. Valores indisponíveis têm marcação própria. |
| `/operador/saude-lojas` | Atividade, pendências, atrasos e status de repasses por unidade. | Abrir ficha da loja com recorte preservado. Indicar a regra de cada alerta. |
| `/operador/indicadores` | Métricas operacionais por prazo e volume, com definição. | Clique abre a origem, filtro por período comparável e legenda ao lado da métrica. |
| `/operador/funil-comercial` | Etapas com quantidade e conversão da mesma coorte. | Selecione uma etapa para abrir os registros daquele período. Descreva base e denominadores. |
| `/operador/relatorios/atendimentos` | Tempo de resposta, volume e assunto por origem do atendimento. | Filtros por canal e categoria, detalhamento para o conjunto de chamados e período exibido. |
| `/operador/avaliacoes` | Volume e distribuição das notas por loja ou tipo. | Filtre pelo contexto da compra e restrinja comentários identificáveis ao papel com acesso. |
| `/operador/relatorios/montar` | Escolha dados, filtros e colunas, com prévia. | Use os campos que o perfil pode ler, explicite limites e só então libere exportação do recorte escolhido. |

### Ajustes, segurança e comunicação

O índice busca por assunto e abre uma seção por vez. Cada seção que altera regra tem estado atual, prévia do efeito, autor da última alteração e histórico. Valores vigentes em contratos já aceitos permanecem disponíveis para consulta na versão original.

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/operador/configuracoes` | Índice por finalidade, com descrições curtas e busca. | Preserve endereços legados e mostre resultados por assunto. Abrir seção coloca foco no título dela. |
| `/operador/configuracoes/taxas` | Campos por frequência, vigência e unidade de medida. | Comparação do efeito em um valor fictício e registro da versão futura. |
| `/operador/configuracoes/parcelamento` | Limites por modalidade e frequência com os campos relacionados agrupados. | Exemplo de calendário e total, com validação dos limites antes de salvar. |
| `/operador/configuracoes/validade` | Duração, prazo de ação e vigência de cada configuração. | Exemplo de expiração e texto exibido à loja quando a proposta vence. |
| `/operador/configuracoes/aprovacao-automatica` | Estado da função existente, regra vigente e perfil autorizador. | Prévia dos critérios e trilha de alteração. A configuração fica desligada por padrão conforme decisão de produto. |
| `/operador/configuracoes/consultas` | Produtos, limite, condições e estado do provedor. | Mostre custo e efeito da configuração sem executar consulta real. |
| `/operador/configuracoes/tarifas` | Comissão, mensalidade e adesão em grupos distintos. | Demonstrativo do cálculo da antecipação e histórico por período de vigência. |
| `/operador/configuracoes/cobranca` | Linha do tempo dos canais e intervalos de cobrança. | Prévia da régua e ligação ao log de tentativas, com avisos condicionados às regras atuais. |
| `/operador/configuracoes/descontos` | Faixas de desconto, finalidade e limites. | Simulação antes/depois e conferência de limites no servidor. |
| `/operador/configuracoes/ofertas` | Modalidades de renegociação e condições de oferta. | Prévia do que o cliente verá e referência à política aplicada. |
| `/operador/configuracoes/repasses` | Frequência e mínimo com regra vigente e escopo. | Exemplo de agendamento e diferença entre agrupamento do envio e valor por venda. |
| `/operador/configuracoes/gestao` | Operação e parâmetros de acesso agrupados pela função. | Descreva impacto, permissão necessária e origem de auditoria. Encaminhar à Equipe ao editar pessoas. |
| `/operador/configuracoes/contato` | Dados exibidos no carnê e canais de contato. | Prévia do cabeçalho do carnê e validação do formato. |
| `/operador/configuracoes/avisos` | Regras de aviso às lojas com escopo e estado. | Prévia de exibição antes de salvar e link para o histórico de comunicados. |
| `/operador/configuracoes/atendimento` | Horário, fuso e parâmetros de atendimento e segurança da seção. | Prévia para período aberto ou fechado e explicação de cada efeito. |
| `/operador/configuracoes/indicacoes` | Critério de elegibilidade, valores e período. | Exemplo de regra aplicada e acesso às indicações pendentes. |
| `/operador/configuracoes/integracoes` | Serviço, estado da última verificação e última atualização. | Mostrar ação de checagem autorizada, estado de homologação e erro resumido. Credenciais ficam mascaradas. |
| `/operador/configuracoes/documentos` | Política de documentos com prazos e finalidade descritos. | Indicar o fluxo afetado e destacar alterações destrutivas antes de confirmar. |
| `/operador/configuracoes/contrato` | Versão, data, rascunho e texto publicado. | Comparação e prévia com valores fictícios, evidência da publicação e acesso às versões anteriores. |
| `/operador/configuracoes/feriados` | Calendário por ano e lista de datas cadastradas. | Prévia da data útil nas etapas afetadas e registro de alterações. |
| `/operador/feriados` | Entrada legada para o calendário. | Encaminhar para a seção canônica preservando os avisos de sucesso ou erro já aceitos pela rota. |
| `/operador/configuracoes/historico` | Alterações por tema, data, autoria e versão. | Comparar antes/depois com segredos ocultos e abrir a seção correspondente. |
| `/operador/mensagens` | Réguas e modelos automáticos por evento e canal. | Prévia do modelo, variáveis disponíveis e última versão com auditoria. |
| `/operador/entregas` | Entregas de mensagens por canal, estado e referência. | Detalhar tentativa, recuperação e motivo de falha. Separar do acompanhamento de entrega de produto. |
| `/operador/whatsapp` | Estado do canal, modelos e motivo de indisponibilidade. | Diagnóstico e links para modelos e log de entrega. Dados de configuração aparecem protegidos. |
| `/operador/respostas` | Biblioteca de respostas por assunto e público. | Prévia e busca na composição da conversa. Inserir o texto no rascunho para revisão antes de enviar. |
| `/operador/equipe` | Pessoa, papel, status e último evento de acesso permitido. | Revisão de permissões antes de convidar ou editar. Inativação com confirmação e auditoria. |
| `/operador/conta` | Dados da conta, senha e métodos de verificação. | Ações de segurança no contexto da conta, com estado, impacto e recuperação. |
| `/operador/auditoria` | Eventos organizados por operação, autoria, origem e data. | Busca por referência, filtro por escopo e exportação restrita ao recorte de auditoria. |
| `/operador/seguranca` | Eventos relevantes e tarefas de segurança com origem. | Encaminhe à conta, equipe ou auditoria correspondente. Mostre a autorização exigida quando aplicável. |
| `/operador/lgpd` | Solicitações por tipo, etapa e prazo. | Trilhas de atendimento com referência, escopo, registro de acesso e exportação autorizada. |
| `/operador/saude` | Serviços, rotinas, fila e tempo da última atualização. | Separar degradado, indisponível e não configurado. Reunir ação de diagnóstico e guia de operação no serviço afetado. |
| `/operador/ajuda` | Busca por tarefa e atalhos de ajuda. | Guias de operação por papel, com retorno à tela que trouxe a pessoa. |

## Loja

A loja usa o painel com o cliente à frente. Comece pelo que ela pode fazer agora e mostre quem está com a próxima ação. A conta com várias unidades vê o nome da unidade ativa junto ao título. Recursos de recebedor, equipe, custos e dados de clientes têm escopo explícito.

### Balcão

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/loja` | “Nova solicitação”, cliente aguardando e três próximos passos mais urgentes. | Exiba “Ação da loja”, “Ação do cliente” e “Ação da CredMaisPay” em cada item. Ajuda inicial sob demanda. Mova totais financeiros para Dinheiro e mantenha só atalhos úteis. |
| `/loja/fichas` | Fichas online novas, em atendimento e convertidas, com origem e horário. | Atribuir ou abrir ficha, indicar solicitação já existente e oferecer “Criar solicitação” quando for elegível. |
| `/loja/simulador` | Preço, entrada, frequência e quantidade. Revisão com parcela, total e calendário. | Comparar duas opções equivalentes. Levar os campos comerciais permitidos à nova solicitação e marcar a condição como simulação. |
| `/loja/tv` | Estado público e tempo da proposta sem dados sensíveis do cliente. | Modo tela cheia, atualização discreta e identificação da unidade para evitar expor filas de outra unidade. |
| `/loja/busca` | Busca da unidade com categorias por tipo e escopo aplicável ao funcionário. | Pesquisa no teclado por destino, nome ou referência autorizada. Autocomplete condicionada às permissões reais. |
| `/loja/notificacoes` | Avisos com horário e indicação de informação ou ação. | Atalho para a solicitação ou chamado. Leitura e filtros independentes da lista de solicitações. |

### Vendas

Solicitações em andamento abrem por “Precisa de você” quando houver casos. Fichas de ótica, oficina e pneus usam as mesmas etapas com campos do segmento. Em pneus, o cadastro da empresa compradora e do representante fica na etapa de identificação.

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/loja/solicitacoes` | Lista com cliente, valor, etapa, de quem depende e próxima ação. | Filtros “Precisa de você”, “Aguardando análise”, “Aguardando cliente”, “Concluídas” e vendedor quando autorizado. Preserve filtro e unidade na volta do detalhe. |
| `/loja/solicitacoes/nova` | Assistente com cliente, compra, documentos e conferência. | Retomar rascunho comercial permitido, validação junto do campo e resumo final. Em B2B, empresa, representante e poderes ficam visíveis antes do envio. |
| `/loja/solicitacoes/[id]` | Protocolo, estágio, responsável e prazo. | Exiba o documento exato a corrigir. Mostre as condições aprovadas e ofereça “Concluir venda” ou “Enviar link de aceite” conforme o estado. |
| `/loja/solicitacoes/[id]/resumo` | Folha de conferência com dados comerciais, documentos enviados e protocolos. | Impressão legível, campos sensíveis reduzidos conforme o perfil e volta ao estágio de edição. |
| `/loja/solicitacoes/[id]/venda` | Linha do tempo de conclusão, envio, identidade, aceite, entrada e entrega. | E-mail e WhatsApp mascarados, histórico de envio e retomada. Entrada e carnê mostram os estados financeiros verificados. |
| `/loja/orcamentos` | Lista de orçamentos com valor, validade e próximo retorno. | Modelo por segmento e conversão para rascunho de solicitação com revisão de campos válidos e origem preservada. |
| `/loja/agenda` | Hoje, vencidos e próximos retornos, com cliente e horário. | Abrir o orçamento ou a compra, registrar retorno e mover data. Exiba ocorrências de laboratório ou retirada quando surgirem da venda ótica. |
| `/loja/funil-comercial` | Fichas, solicitações, aprovações e vendas no recorte escolhido. | Cada etapa abre sua lista. Compare a conversão por período e unidade apenas no escopo permitido. |
| `/loja/pos-venda` | Acompanhamento por vencimento e etapa de entrega, laboratório, retirada, troca ou devolução. | Ao atualizar, identifique o efeito sobre o atendimento. Rastreio ótico informa o andamento. Ações que alteram venda seguem a regra e o perfil existentes. |
| `/loja/vendas-pagas` | Registros de pagamentos feitos diretamente na loja, por data e forma. | Formulário e conferência do total no mesmo eixo. Separar visão de caixa de vendas financiadas. |
| `/loja/vendas-pagas/[id]` | Resumo do registro e forma de pagamento com referência. | Imprimir comprovante adequado ao registro e acessar a origem e o histórico de ajuste permitido. |
| `/loja/produtos` | Catálogo por categoria, preço e disponibilidade da unidade. | Buscar por referência e atributos. Em pneus, filtros de medida e aplicação a partir do que o cadastro já contém. |
| `/loja/produtos/novo` | Formulário por categoria com dados essenciais, preço e variantes aplicáveis. | Sugira campos do segmento após a categoria. Confira variantes e total antes de salvar. |
| `/loja/produtos/[id]` | Identidade, variantes e estado do produto. | Separar edição comercial do histórico de movimentos de estoque. |
| `/loja/produtos/estoque` | Saldo atual e movimentos por item, variação e período. | Histórico filtrável, saldo insuficiente explicado e registro de movimento com quantidade e motivo quando autorizado. |
| `/loja/etiquetas` | Seleção de itens e prévia da impressão ao lado. | Modelos de etiqueta e cartaz com número de páginas, preço e identificação pertinentes. |

### Clientes

Comece pela busca do cadastro. Separar busca interna da unidade e consulta de crédito paga ajuda a evitar consulta indevida. O histórico de compra é contextual e acessível segundo o vínculo.

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/loja/clientes` | Lista autorizada com nome, contato mascarado e última compra. | Abrir o cadastro e filtrar por situação comercial. Importar e exportar aparecem somente com autorização. |
| `/loja/clientes/novo` | Campos mínimos, consentimento aplicável e revisão do contato. | Verifique possível cadastro existente antes de repetir, com retorno à busca da unidade. |
| `/loja/clientes/[id]` | Pessoa ou empresa, contatos, compras e pendências da unidade. | Nova solicitação, atualização de contato e documentos conforme capacidade. Posicione pós-venda e atendimento perto da compra. |
| `/loja/clientes/[id]/editar` | Dados editáveis por seção com valor atual e campos modificados. | Informe quando a correção exige confirmação de contato, com resumo do que mudou. |
| `/loja/clientes/importar` | Etapas de arquivo, conferência e resultado. | Modelo CSV, detecção de linhas inválidas e duplicadas e relatório do que entrou. Confirmação após prévia do recorte. |
| `/loja/consulta` | Busca de cadastro por CPF no escopo permitido, com próximo passo. | “Ver cadastro”, “Iniciar solicitação” ou caminho de correção apropriado ao resultado. Identifique a operação como busca de cadastro. |
| `/loja/consultas` | Tipo de consulta, custo, saldo e finalidade antes da confirmação. | Mostre total ao lado do botão. Em tentativa incerta, abra o histórico para conferir estado antes de repetir. |
| `/loja/consultas/historico` | Consultas feitas com data, tipo, custo e estado, sem dados em excesso. | Filtros por período e tipo. Acesso protegido ao resultado correspondente. |
| `/loja/consultas/[id]` | Resultado permitido com origem, tipo e data. | Mantenha documento auditado e retorno à consulta ou à ficha de origem. |
| `/loja/consultas/precos` | Preços e composição por tipo em lista comparável. | Atalho para iniciar a consulta escolhida mantendo a seleção. |
| `/loja/consultas/recarga` | Saldo, valor selecionado e estado da recarga. | Confirmação separada da tentativa. Histórico de crédito e mensagem de espera quando o provedor está processando. |
| `/loja/recompra` | Clientes elegíveis por recorte e motivo de elegibilidade. | Gerar oportunidade ou rascunho conforme a regra. Mostre contato permitido e última compra. |
| `/loja/avaliacoes` | Notas, período e relação com compras da unidade. | Filtre pela etapa ou período e abra o contexto autorizado para tratar a ocorrência. |

### Dinheiro

O topo mostra a unidade, a data e os valores que ajudam a agir. As categorias seguem os eventos financeiros de origem. Mensalidades e o movimento do balcão têm rotinas próprias.

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/loja/financeiro` | Confirmado, previsto e em revisão, com data e origem. | Atalhos para recebimentos, caixa e relatórios já filtrados. Quando uma fonte falha, o restante continua acessível. |
| `/loja/repasses` | Lista de antecipações e transferências por estado, data e venda. | Expandir valor bruto, comissão, líquido e destino mascarado. Extrato e arquivo OFX seguem o recorte autorizado. |
| `/loja/recebiveis` | Endereço legado que leva a Antecipações. | Preserve o redirecionamento. A previsão e o motivo de espera aparecem na tela de destino e na venda correspondente. |
| `/loja/caixa` | Movimento do dia por origem e forma, com lançamentos visíveis. | Atalhos de revisão e exportação. Alterar um movimento exige a capacidade do papel e o motivo aplicável. |
| `/loja/relatorios` | Saúde da carteira e vendas em um período, com gráfico e contagem. | Abra o recorte detalhado, preserve o período e identifique quantidades comparáveis. |
| `/loja/cobrancas` | Clientes em atraso da unidade, valores e situação. | Detalhe do atendimento autorizado e estado de acordo. Texto identifica a CredMaisPay como responsável pela cobrança. |
| `/loja/mensalidade` | Valor, competência, data e estado do pagamento da unidade. | Próxima ação de regularização e histórico de cobranças. Quando a unidade estiver bloqueada, deixe Mensalidade e Suporte acessíveis conforme o perfil. |
| `/loja/desempenho` | Resultado e metas do período quando disponíveis ao responsável. | Exiba a definição da meta e acesso aos registros de origem. Ranking fica em detalhe para o perfil que já pode consultá-lo. |

### Minha loja, divulgação e ajuda

As ações frequentes de ajuda entram também nas telas de erro e confirmação. Um diretório acessível agrupa recursos raros. O tour é retomado por opção, com mídia e instruções perto da tarefa.

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/loja/perfil` | Dados comerciais e contatos públicos da unidade. | Prévia da ficha pública e indicação de campos que precisam de validação antes de publicar. |
| `/loja/conta` | Conta pessoal, unidade ativa, acessos e segurança. | Explicar troca de unidade, 2FA e senha. Links para configuração da rede aparecem somente conforme o vínculo. |
| `/loja/equipe` | Pessoas da unidade, perfil aplicado, estado e escopo. | Convidar, editar permissões ou suspender pessoa autorizada. Mostrar resumo dos acessos resultantes antes de salvar. |
| `/loja/historico` | Atividades da unidade por tipo, responsável e data. | Busca por referência e links para eventos e registros que o papel pode consultar. |
| `/loja/modulos` | Diretório pesquisável de módulos permitidos com descrições de tarefa. | Filtre por finalidade e conserve acesso contextual às telas raras sem expandir o menu. |
| `/loja/divulgacao` | Link da ficha, QR e cartaz, com unidade identificada. | Prévia do que o cliente verá e opções claras de copiar, imprimir ou abrir o formulário. |
| `/loja/materiais` | Materiais por tipo, canal e segmento. | Prévia, download e identificação da versão. |
| `/loja/comunicados` | Comunicados publicados para a unidade em ordem de relevância. | Estado lido, data e link à ação relacionada quando houver. |
| `/loja/novidades` | Mudanças recentes pertinentes ao perfil. | Agrupe por recurso e inclua atalho para usar ou aprender. |
| `/loja/mural` | Lembretes internos com unidade e validade. | Mostrar quem publicou e expirar avisos antigos conforme a regra existente. |
| `/loja/ajuda` | Perguntas por tarefa, busca e caminho claro para suporte. | Sugestões contextualizadas ao ponto do fluxo em que a pessoa pediu ajuda. |
| `/loja/tutorial` | Índice de guias com título de tarefa e tempo estimado. | Navegue por papel e acompanhe guia na ordem da rotina. |
| `/loja/tutorial/[slug]` | Passo a passo com ação principal e exemplo fictício. | Links para abrir a tarefa e retornar ao guia. Texto e imagens acessíveis no celular. |
| `/loja/treinamento` | Exercícios por perfil e progresso. | Prática com dados fictícios, revisão de cada etapa e acesso ao guia relevante. |
| `/loja/suporte` | Chamados da unidade por protocolo, data e situação. | Novo chamado com categoria e campo para anexos. Referência da venda ou solicitação conforme a origem. |
| `/loja/suporte/[id]` | Conversa, status e última resposta, com protocolo no topo. | Atualização sem perder posição. Envio de anexos privados com prévia e sinal de sucesso ou falha. |

## Matriz e filiais

Use uma rede como a **Ótica Lustosa** para checar o desenho, com dados fictícios na prévia. A pessoa administradora vê apenas a matriz e as filiais sob sua administração. Um funcionário autorizado em duas unidades pode ter papéis diferentes em cada uma. A estrutura em rede tem uma visão consolidada de consulta e uma visão operacional para cada unidade.

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/unidades` | Seletor com nome, identificação da unidade e situação de acesso. | Indique a unidade desta aba, o perfil nela e “Visão da rede” quando aplicável. Só mostre unidades permitidas. |
| `/unidades/resumo` | Período, total da rede e comparação por unidade. | Ações para ver propostas, dinheiro e equipe da unidade correspondente. Identifique o que é posição atual e o que usa o período selecionado. |
| `/unidades/solicitacoes` | Abas por propostas, fichas, vendas no crediário, balcão e pós-venda. | Compare unidades no mesmo recorte e abra a operação local. Filtros e contagens respeitam a autorização por categoria e unidade. |
| `/unidades/financeiro` | Caixa, antecipações, repasses de outras origens e mensalidades por unidade. | Separe previsto e creditado. Exiba período, origem da movimentação e conta recebedora aplicável àquela venda. A exportação aplica o mesmo conjunto de unidades. |
| `/unidades/equipe` | Lista de pessoas com papéis por unidade e status de convite. | Convite pela pessoa administradora, seleção de unidades, perfil inicial e permissões por ação. A confirmação mostra o efeito por unidade. |
| `/unidades/nova` | Assistente de abertura com vínculo, dados e revisão. | Pré-preencher apenas dados permitidos do responsável, mostrar pendências e informar quando a CredMaisPay validará a unidade antes da ativação. |

### Gestão de funcionários e permissões

| Passo da administradora | Composição e resultado |
| --- | --- |
| **1. Escolher a pessoa** | Parta da equipe da rede ou da unidade. Permita convidar por e-mail ou vincular uma pessoa existente quando o fluxo atual admitir. Mostre “Convite pendente”, “Ativo” ou “Suspenso”. |
| **2. Escolher as unidades** | Mostre unidades autorizadas com nome e identificação. Confira se a administradora pode conceder a ação em cada unidade antes de abrir o editor. |
| **3. Configurar capacidades** | Comece pelos perfis disponíveis e permita personalizar por área. Agrupe solicitações, vendas, clientes e documentos, caixa e repasses, consultas, estoque, agenda e suporte. A leitura dos próprios registros e de toda a unidade deve aparecer como escopos distintos quando suportados. |
| **4. Revisar o que muda** | Exiba acessos concedidos e removidos por unidade. Destaque exportar, abrir documento, concluir venda, cancelar, consultar crédito com custo e movimentar dinheiro. |
| **5. Confirmar e auditar** | Informe resultado por pessoa e unidade. Na revogação de uma filial, mantenha visíveis os outros acessos da pessoa. O histórico apresenta quem mudou, quando e o efeito. |

O editor se apoia nas capacidades reais em `src/lib/store/permissions.ts`. A navegação, o relatório, a exportação, a abertura direta de URL e a ação de gravação verificam o mesmo escopo. A matriz não administra filiais de outra rede. Trocar de unidade numa aba conserva o contexto das demais. O painel do operador permanece um espaço separado da gestão da loja.

Na edição de uma unidade, mostre o resumo de cada grupo e expanda ações individuais quando a pessoa escolher “Personalizar”. As escolhas iniciais seguem os perfis existentes de gerente, vendedor e caixa. O resumo (somente leitura) mostra os acessos efetivos após aplicar o perfil e as exceções da pessoa.

| Grupo no editor | Pode ver | Pode fazer |
| --- | --- | --- |
| Solicitações e vendas | Fichas, solicitações e vendas próprias ou atribuídas. O acesso de toda a unidade tem uma opção própria. | Criar, complementar, atribuir ficha online, enviar ou registrar aceite, exportar propostas, concluir venda e solicitar cancelamento. Atribuir exige visão da unidade. |
| Clientes e documentos | Cadastro da unidade e documentos privados, com acesso ao registro verificado. | Criar, editar, arquivar ou restaurar cadastro. Importar e exportar com permissões próprias. |
| Caixa e recebimentos | Movimento de caixa, antecipações, outros repasses, mensalidades e relatórios financeiros. | Lançar no caixa, pagar mensalidade e exportar os recortes financeiros autorizados. |
| Produtos e estoque | Catálogo, variantes, saldos e movimentos. | Editar catálogo, movimentar estoque e gerar etiquetas. |
| Agenda e pós-venda | Agenda, orçamentos, entregas, trocas e devoluções da unidade. | Atualizar retornos, orçamentos e ocorrências de pós-venda. |
| Suporte | Chamados e conversas da unidade. | Abrir e atualizar chamados, enviar mensagens e anexos permitidos. |
| Consultas de crédito | Histórico e resultados autorizados. | Consultar com confirmação de finalidade e custo, ou recarregar saldo. Cada ação tem permissão própria. |

**Exemplo de revisão.** Uma vendedora pode criar e complementar fichas na Filial 1. Na Filial 2, vê somente suas solicitações autorizadas. A pessoa do caixa pode lançar pagamentos diretos somente na Filial 2. A administradora vê os dois conjuntos e um consolidado das unidades que administra. O teste de aceitação tenta abrir um detalhe, um arquivo e uma exportação fora do escopo, além de conferir a diferença entre retirar o acesso da Filial 1 e suspender toda a conta.

## Cliente

A tela começa pela obrigação ou tarefa mais próxima. Pagamentos continua visível na barra inferior. O app mostra valores e estados das compras que a sessão pode ler. Em dispositivo compartilhado, proteja dados persistidos, formas de autenticação e valores conforme as opções existentes.

### Início, pagamentos e compras

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/cliente/inicio` | Card com a próxima ação pertinente, como assinar contrato, pagar parcela disponível ou acompanhar um comprovante. | Valor, vencimento e ação no mesmo card. Abaixo, compras recentes e avisos de ajuda úteis. Sempre explique o que está aguardando uma confirmação. |
| `/cliente/pagamentos` | Segmentos “Em aberto”, “Em atraso” e “Pagos”, com filtro por compra e período. | Mostre formas realmente disponíveis. Detalhe com Pix, boleto, comprovante e recibo conforme o estado. Preserve o filtro ao fechar a parcela. |
| `/cliente/negociar` | Dívida elegível e opções de acordo com total, entrada e calendário. | Compare o estado atual e o acordo em análise. Mostre revisão antes de aceitar e o estado do acordo cancelado ou indisponível. |
| `/cliente/compras` | Compras em andamento e encerradas, com loja, valor e estado comercial. | Busca e filtros por período. Abra a compra com as ações de contrato, entrega e pagamento em contexto. |
| `/cliente/compras/[saleId]` | Cabeçalho da compra, próxima ação e linha do tempo. | Contrato da versão assinada, estado de laboratório ou retirada quando aplicável, parcelas, recibos e pós-venda. Cada ação volta para a compra. |
| `/cliente/pos-venda` | Pedidos de entrega, troca ou devolução por compra, com protocolo. | Acompanhar situação e abrir ajuda já vinculada à compra. Mostrar prazo somente quando registrado. |
| `/cliente/documentos` | Contratos, carnês, recibos e documentos liberados, agrupados por compra e tipo. | Busque por data e compra. Explique quando o documento ainda está em emissão ou depende de confirmação. |
| `/cliente/historico` | Linha do tempo por data e tipo, com indicação de compra ou parcela. | Filtros estáveis, retorno ao recorte e links para as telas de origem. |

### Conta, contato e recursos complementares

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/cliente/mais` | Conta pessoal, meios de contato, segurança e ajuda. | Agrupe benefícios e planejamento numa seção secundária. Indique o dispositivo atual quando disponível. |
| `/cliente/seguranca` | Estado dos métodos de entrada e do dispositivo pessoal. | Orientação de cadastro, remoção e recuperação. Biometria do aparelho serve ao acesso ao app. A selfie do aceite pertence à compra. |
| `/cliente/avisos` | Avisos recentes ou não lidos, com tipo e data. | Abra a compra ou a tarefa ligada ao aviso. Mostre mensagens operacionais antes de comunicações opcionais. |
| `/cliente/ajuda` | Perguntas frequentes por tarefa e busca curta. | Leve à conversa ou tarefa corrente, com termos de pagamento e acesso usados no app. |
| `/cliente/atendimento` | Compra ou assunto selecionado, chamados recentes, protocolos e conversa. | Novo pedido contextual, confirmação de envio e recuperação de anexo sem perder a descrição. |
| `/cliente/financas` | Valores pagos e futuros por mês, com data de referência. | Tabela equivalente ao gráfico e atalhos aos pagamentos. Ajuste de planejamento fica abaixo do resumo. |
| `/cliente/oportunidades` | Oportunidades reais disponíveis e suas condições. | Priorize relevância e validade. Estados de vazio são curtos e recursos opcionais ficam em Conta. |
| `/cliente/indique` | Regra do benefício, link e status das indicações permitidas. | Compartilhamento explícito pelo cliente e histórico simples de elegibilidade. |
| `/cliente/lojas` | Lojas autorizadas, com nome, categoria e região. | Filtros e atalho para ficha ou simulação da unidade escolhida. |
| `/cliente/simular` | Valor, frequência, parcelas e total estimado. | Comparar opções disponíveis e voltar à compra ou loja de origem. Identifique a estimativa. |

### Acesso do cliente

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/cliente` | Formulário central atual com CPF e método de acesso. | Destaque a escolha de código ou link e as opções do aparelho pessoal. Estado de tentativa, expiração e recuperação permanece na mesma etapa. |
| `/cliente/link` | Confirmação clara ao abrir o link do WhatsApp. | Exiba texto para link ausente, vencido ou inválido e mantenha a ação explícita de entrar. |
| `/cliente/confirmar-contato` | Etapa de confirmação com contato mascarado e resultado. | Explique expiração e como solicitar correção novamente. Depois da confirmação, direcione ao login e informe o que foi atualizado. |

## Rua

O vendedor usa o painel no celular e pode estar com conexão instável. Quando houver coordenação, a visualização de equipe aparece apenas no escopo permitido. A meta oferece contexto em Ganhos e fica atrás das tarefas do dia.

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/rua` | “Nova ficha”, retornos de hoje, vencidos e fichas enviadas. | Ofereça retomada da ficha comercial permitida e acesso ao comprovante de envio. Deixe meta e comissão em links secundários. |
| `/rua/agenda` | Hoje, próximos dias e atrasados por cliente e loja. | Registro de contato, reagendamento e acesso à oportunidade. O grupo de contatos da equipe aparece com permissão de coordenação. |
| `/rua/oportunidades` | Lista por etapa e próxima conversa, com busca e loja vinculada. | Botões contextuais de contato permitido, registro do retorno e filtro do vendedor para coordenação. |
| `/rua/oportunidades/[id]/ficha` | Formulário com resumo do contato escolhido e loja de destino. | Reaproveitar campos permitidos, revisar a origem e evitar envio repetido em caso de conexão instável. |
| `/rua/nova` | Assistente curto por etapa com loja, dados comerciais e revisão. | Resultado com protocolo, horário e status. Falha mantém campos permitidos e oferece retomada sem armazenar documentos no aparelho. |
| `/rua/metas` | Meta do período, progresso e o que entra no cálculo. | Detalhe de visitas realizadas, pendências e comparação só no escopo autorizado. Integrar a navegação em Ganhos. |
| `/rua/comissoes` | Confirmada, prevista, cancelada e registrada como paga, conforme dados disponíveis. | Extrato por período e venda, com origem do pagamento e exportação autorizada. |

## Links públicos e acesso

No celular, cada link mostra a tarefa, prazo quando disponível e contato de recuperação. A etapa só avança após confirmação do servidor. Links, fotos, documentos e valores permanecem protegidos conforme as regras de cada operação.

### Solicitação, documentos, identidade e pagamento

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/ficha/[slug]` | Loja responsável, etapas da ficha e lista de documentos da modalidade. | Formulário por segmento, resumo antes de enviar e protocolo. B2B identifica empresa e representante quando a loja usar essa modalidade. |
| `/simular/[slug]` | Simulação da unidade com resultado e condições em destaque. | Levar valores comerciais à ficha e indicar que a aprovação tem etapa própria. |
| `/enviar/[token]` | Lista de documentos solicitados, com situação por item. | Mostrar o que falta, validar o arquivo e preservar envios já concluídos quando outro falhar. Expiração orienta contato com a loja. |
| `/identidade/[token]` | Instrução em tela, permissão de câmera e enquadramento progressivo. | Separe nova captura, câmera indisponível, processamento e revisão humana. Reutilize o padrão de captura na jornada de aceite quando homologada. |
| `/c/[token]` | Contrato pendente abre pela confirmação de identidade e revisão. Contrato aceito abre no próximo passo da compra. | Unifique passos de documento, selfie, revisão e assinatura conforme homologação. Disponibilize via assinada, protocolo, entrada ou parcelas segundo o estado. |
| `/pagar/[token]` | Obrigação, loja ou acordo de origem, vencimento e valor atual. | Exiba só o instrumento disponível. Em conferência de comprovante, mostre o acompanhamento. Expiração orienta como obter outro link. |
| `/crediario/carnes/[saleId]` | Carnê no formato de leitura e impressão, com compra, parcelas e beneficiário. | Prévia de impressão, identificação de parcela paga ou indisponibilidade e link de retorno protegido. |

### Entrada no painel, cadastro de loja e área institucional

| Tela atual | Composição da primeira leitura | Recurso a acrescentar ou organizar |
| --- | --- | --- |
| `/entrar` | Formulário central atual, e-mail, senha e recuperação perto dos campos. | Una os rótulos de acesso nos dois domínios e só apresente demonstração quando habilitada. |
| `/entrar/verificar` | Métodos disponíveis, destino mascarado e código. | Preserve o método e o feedback de envio, mantenha recuperação acessível e trate código inválido no mesmo formulário. |
| `/recuperar-senha` | E-mail cadastrado, botão único e confirmação da solicitação. | Texto informa próximo passo sem revelar se a conta existe. |
| `/definir-senha` | E-mail de acesso, campos da senha e ação principal. | Feedback de conclusão encaminha ao painel definido pelo papel. |
| `/auth/confirmar` | Confirmação do tipo de convite ou recuperação, com próximo passo. | O clique explícito confirma o uso. Links expirados encaminham à recuperação correspondente. |
| `/auth/erro` | Motivo em linguagem simples e caminho aplicável para voltar. | Distinguir link vencido de erro temporário quando houver evidência, com ação adequada. |
| `/acesso-negado` | Situação de acesso e ação para retornar, trocar de conta ou buscar o responsável. | Quando aplicável, identifique a unidade ou o papel necessário sem expor dados protegidos. |
| `/inicio` | Entrada intermediária para a área autorizada. | Direcionar por papel, unidade disponível e exigência de verificação. Preserve o escopo em rotas legadas. |
| `/instalar` | Instruções para instalar o painel do domínio atual. | Mostrar instruções pertinentes ao navegador e alternativa de continuar na web. |
| `/cadastro-loja` | Formulário público com segmento e documentação pertinentes. | Mostrar requisitos, revisão e protocolo com o próximo passo. |
| `/cadastro-loja/[token]` | Cadastro vinculado ao convite, com rede e e-mail esperado quando aplicável. | Deixe clara a loja ou filial de destino, estado do convite e caminhos de correção. |
| `/cadastro-loja/acompanhar/[token]` | Situação, última atualização e pendências por campo. | Acompanhar análise, corrigir quando habilitado e ver próximos passos depois da aprovação. |
| `/` | Entrada que encaminha ao login quando o serviço está configurado. | Preserve o encaminhamento. Em indisponibilidade, mostre a ação de tentar novamente e o canal de ajuda. A página institucional fica no endereço próprio. |
| `/crediario-digital` | Explicação do produto e passos para começar. | Fluxos da loja e do cliente ancorados nas ações correspondentes. Condições aplicáveis ficam claras. |
| `/lojas` | Diretório público de lojas conforme dados publicados. | Pesquisa por região e categoria e encaminhamento à ficha segura da unidade. |
| `/termos` | Documento com versão, data e índice acessível. | Leia em celular, imprima e encontre o trecho pertinente. Termos de navegação e contrato da compra ficam identificados pelo nome. |
| `/privacidade` | Política organizada por tema e canal de exercício de direitos. | Acesso pelo ponto da jornada que coleta os dados e texto integral pesquisável. |
| `/excluir-conta` | Explicação do pedido, confirmação e canais disponíveis. | Mostre protocolo e recuperação de falha. A ação depende da validação de identidade e regras aplicáveis já definidas. |
| `/demo` | Índice de experiências demonstrativas. | Identifique os dados fictícios e reencaminhe ao painel público quando encerrar. |
| `/demo/carne` | Exemplo fictício de carnê com as mesmas seções do documento real. | Prévia em celular e impressão. |
| `/demo/cobrancas` | Exemplo fictício de estados e opções de pagamento. | Mostrar comunicação de pendência, confirmação e falha em modo demonstração. |

Os downloads e respostas de documento associados a essas páginas seguem o mesmo escopo da compra, da unidade e da tarefa. Exemplos incluem a via assinada, o arquivo CSV, o OFX, a etiqueta, o boleto e o PDF. Páginas inexistentes e falhas gerais oferecem um caminho de volta ao painel aplicável.

## Sequência de entregas

Cada entrega abre com uma prévia navegável usando as telas reais e dados fictícios. A composição deve ser aprovada no fluxo de trabalho, de um painel ao outro. Use um lote por jornada e registre quais rotas, papéis e estados foram validados. Para execução, use `executing-plans` ou `subagent-driven-development`, com uma prova de funcionamento em cada lote.

| Entrega | Arquivos de entrada e trabalho | Resultado que permite seguir |
| --- | --- | --- |
| **0 · Inventário e referência de experiência** | Menus em `src/components/app-shell.tsx`, `src/lib/store/navigation.ts`, `src/app/cliente/(app)/customer-nav.tsx`, `src/app/rua/field-nav.tsx` e `src/app/unidades/layout.tsx`. Gere a matriz de destinos atuais por papel, capture a rotina comum e registre quantos passos, tempo e erros ocorrem nos testes. | Cada papel encontra a sua primeira tarefa. A lista de URLs atuais, seus parâmetros, filtros, permissões e destinos legados tem um teste de volta e outro de acesso direto. |
| **1 · Base visual e navegação** | Shells e menus acima, `src/styles/skin.css`, `src/styles/task-layout.css` e catálogo. Monte a estrutura para cabeçalho com escopo, barra de filtros, fila, ficha, estados locais e item ativo. Aplique o mapa primeiro a Balcão e Crédito. | Desktop, celular e teclado encontram a mesma função. Seletor, busca, abas, foco e atalho preservam o escopo. Alteração isolada de layout não mexe nas regras da venda. |
| **2 · Ficha, análise e envio de aceite** | `src/components/application-form.tsx`, `src/app/ficha/[slug]/page.tsx`, `src/app/loja/solicitacoes/`, `src/app/operador/fila/page.tsx`, `src/app/operador/analise/page.tsx` e `src/app/operador/solicitacoes/[id]/page.tsx`. Use estados atuais em um mapeamento comum de próxima ação. | Loja ou cliente envia, operador revisa e decide, loja vê o resultado, conclui a venda e escolhe canal cadastrado. Passe por complemento, recusa, expiração, falha de envio e B2B. Visual primeiro, sem depender da troca do motor de visão. |
| **3 · Identidade, assinatura e confirmação** | `src/app/identidade/[token]/`, `src/app/c/[token]/`, `src/app/api/contratos/aceite/`, `src/app/api/identidade/[token]/` e `services/vision/`. Primeiro abra uma prévia dos estados. Depois integre e homologue OCR, comparação facial, revisão e persistência de evidência. | Foto ilegível, sem câmera, selfie inconclusiva, erro do serviço, expiração, reenvio e troca de sessão têm caminho de retomada. Via assinada, versão e evidência conferíveis. Valide licença dos pesos, precisão, desempenho, controles de privacidade e custo aprovado antes de habilitar em uso real. |
| **4 · Cobrança, pagamentos e antecipação** | `src/app/operador/financeiro/`, `src/app/operador/conciliacao/`, `src/app/operador/repasses/`, `src/app/loja/financeiro/`, `src/app/loja/repasses/`, `src/app/cliente/(app)/pagamentos/` e `src/app/pagar/[token]/`. Use os estados de origem no resumo, nos detalhes e no exportador. | Total vinculado aos registros. Um aceite e uma entrada elegíveis geram uma antecipação por venda. Confirme indisponibilidade, duplicata, timeout, estorno e parcial no ambiente de homologação. |
| **5 · Operação da matriz e equipe** | `src/app/unidades/`, `src/app/loja/equipe/`, `src/lib/store/permissions.ts`, `src/lib/store/units-summary.mjs` e respectivos testes. Use a seleção de unidade e o recorte de rede que já existem. Mostre revisão de permissões antes de gravar. | Responsáveis e funcionários em duas unidades só veem seus recursos autorizados. Revogação de um vínculo preserva o outro. Duas abas mantêm contextos próprios. |
| **6 · Relacionamento e trabalho móvel** | Cliente em `src/app/cliente/(app)/`, atendimento e suporte do operador e loja, e Rua em `src/app/rua/`. Traga a ajuda para o registro e trate envio e anexos em conexão instável. | Cliente encontra contrato, recibo, entrega e suporte sem navegar pela Conta inteira. Loja e equipe de rua retomam a solicitação e o contato com protocolo. |
| **7 · Catálogo, relatórios e ajustes** | Catálogo, agenda, materiais e estoque da loja. Resultados e configurações do operador. Revise tela por tela nas tabelas acima e aplique a estrutura de filtros, comparação e histórico. | Cada relatório responde uma pergunta e seus números batem com o recorte. Alteração de regra tem confirmação, vigência e histórico. Recursos secundários continuam localizáveis. |

As áreas de maior frequência seguem primeiro. O refinamento de relatórios, do catálogo e de configurações pode prosseguir depois de pactuar os padrões de navegação e dados. A troca de modelo de OCR, os recursos com custo e as mudanças de competência de aprovação exigem decisão de produto e homologação próprias.

### Recursos a ganhar sem ampliar o menu

| Recurso | Onde aparece | Decisão de escopo |
| --- | --- | --- |
| **Próxima ação com responsável e prazo** | Fila, ficha, venda, compra e acompanhamento do link. | Primeira entrega funcional. Derive do estado existente. Vai para a operação certa com o mínimo de cliques. |
| **Revisão lado a lado** | Mesa de crédito, conciliação e gestão de permissões. | Regularize ações existentes. No celular, transforme os painéis em passos com retorno e resumo persistente. |
| **Visão consolidada com acesso ao detalhe** | Matriz e filiais, Dinheiro e Resultados. | Comece com o recorte e totais autorizados atuais. Use agregação no banco quando a lista é paginada. |
| **Comparação de condições** | Simulador de venda e revisão de acordo. | Inicialmente duas condições com a mesma base e custos explicados. Aparece dentro da simulação. |
| **Filtros recuperáveis e favoritos** | Listas de crédito, cobrança, vendas e repasses. | Primeiro manter recorte na URL. Depois testar favoritos apenas quando repetição da tarefa justificar, com autorização revalidada ao abrir. |
| **Fluxos guiados e retomada** | Abertura de loja, criação de solicitação, captura de identidade e cadastro de funcionário. | Coloque revisão perto da confirmação. Em rascunhos locais, mantenha somente dados comerciais permitidos. |
| **Contexto da operação em ajuda e suporte** | Venda, parcela, conciliação e gestão de loja. | Preencha referências seguras ao abrir um chamado. Confirme categoria e descrição antes de enviar. |
| **Rastreio de tentativa e confirmação** | Aceite por WhatsApp ou e-mail, emissão e antecipação. | Use o estado do serviço ou do registro. Envio, entrega, processamento e confirmação têm textos próprios. |

As páginas carregam primeiro a próxima ação e os registros da primeira página. Consultas analíticas, prévias, documentos e exportações abrem sob demanda. Reaproveite os estilos e componentes disponíveis antes de criar outros. Meça também o efeito de múltiplas contagens ou filtros na mesma página. A disponibilidade de um bloco de resumo tem tratamento próprio para evitar telas inteiras indisponíveis por falha parcial.

### Critérios de aceitação por jornada

| Jornada | Cenários que precisam passar |
| --- | --- |
| **Loja → Crédito → Cliente** | Uma ficha de balcão, uma ficha online e uma ficha da rua entram com origem, prazo e protocolo. A loja vê complemento e aprovada. O link no canal cadastrado abre a etapa válida. Revisão inconclusiva mantém o caso pendente para a pessoa responsável. Assinatura confirmada conserva a versão do contrato. |
| **Pneus B2B** | CNPJ da compradora, representante e poderes ficam distinguíveis na ficha e no contrato. O representante usa seu contato cadastrado na confirmação. Entrada exigida ou dispensada reflete a regra da venda. Antecipação usa valor líquido e gera um único registro elegível. |
| **Ótica e oficina** | Catálogo e ficha mostram campos do segmento. Na ótica, laboratório, pronto para retirada e retirado aparecem no pós-venda. O andamento de entrega preserva o contrato, a cobrança e os valores conforme as regras existentes. |
| **Rede e equipe** | A administradora consulta as filiais autorizadas e filtra por unidade. Perfil da filial A e perfil da filial B são diferentes. O usuário sem a ação é impedido via menu, ação, URL direta, download e busca. Concessão e revogação deixam histórico. Unidade bloqueada oferece a resolução adequada. |
| **Pagamento e repasse** | Saldo e evento confirmado, previsto, em conferência, falha temporária e indisponível aparecem corretamente. Duplicidade, erro depois do aceite, webhook fora de ordem e comprovante em revisão preservam vínculo, segurança e valores. |
| **Cliente no celular** | Contrato, Pix ou boleto disponível, recibo, negociação e entrega são encontrados pela tarefa. Link inválido, pagamento já efetuado e recuperação de contato têm próximo passo explícito. |
| **Rua e atendimento** | Meia ficha em conexão ruim tem retomada segura. Repetição de clique mantém um único protocolo. Conversa, anexos e responsável permanecem no registro certo. |
| **Componentes e legibilidade** | Confira 320 px, 390 px, desktop com 1366 px e 200% de zoom. Verifique temas claro, escuro e alto contraste, navegação por teclado, foco visível, títulos longos, alvos de toque e movimento reduzido. Tabelas largas confinam a rolagem à própria área. |

### Como medir e aprovar cada lote

- [ ] **Fotografar o cenário atual.** Registre o commit, papel, unidade, dados fictícios, largura, cliques e tempo de conclusão. Repita o mesmo roteiro sobre a prévia.
- [ ] **Aprovar a composição.** A ação principal aparece na primeira leitura. O documento, filtro ou relatório aparece no contexto pedido. Compare a versão anterior e a nova com o mesmo conteúdo.
- [ ] **Conferir fluidez.** Metas de desenho para a prévia são abrir Nova solicitação em uma ação a partir do Balcão, abrir a próxima tarefa da fila em uma ação, chegar ao pagamento disponível em até duas ações a partir de Início e chegar à gestão da rede em até duas ações para quem tem acesso. Alterações que exijam confirmação, verificação e decisão seguem as regras existentes.
- [ ] **Testar os estados.** Faça o caminho principal e a recuperação de vazio, erro, expiração, falta de permissão e timeout. Na volta do detalhe, compare filtros, página e unidade. Verifique telas pequenas, teclado e impressão nas rotas aplicáveis.
- [ ] **Validar a execução.** Ao implementar, rode lint, tipos, testes e build. Para mudanças de banco, use banco descartável, testes SQL e testes de acesso por papéis. Use ambientes de homologação e dados fictícios no financeiro e na identidade. A aprovação visual e a funcional têm evidências próprias.
- [ ] **Preparar a entrega do lote.** Registre o que entrou, o que depende de uma integração e como voltar. Valide com o mesmo artefato no staging antes da publicação autorizada.

**Primeiro corte de execução.** Desenhar e validar juntos `/loja`, `/loja/solicitacoes/nova`, `/operador/fila`, `/operador/solicitacoes/[id]`, `/loja/solicitacoes/[id]/venda` e `/c/[token]`, com os cenários ótica, loja de pneus B2B e evidência inconclusiva. Esse corte define o padrão de cabeçalho, lista, ficha, etapas e evolução de status que as demais telas vão seguir.

| Tela do primeiro corte | Composição em desktop | Composição no celular |
| --- | --- | --- |
| Balcão da loja | Unidade e “Nova solicitação” no cabeçalho. Cliente em espera e próximas ações na coluna principal. Pendências e agenda aparecem abaixo ou em uma coluna curta. | Unidade, botão de criar e primeira pendência na primeira leitura. Pendências em lista com responsável e prazo. |
| Nova solicitação | Etapas Cliente, Compra, Documentos e Revisão. Formulário em uma coluna e resumo comercial na lateral quando houver espaço. | Uma etapa por vez, com botão “Continuar” depois dos campos. Ao revisar, abra a etapa e o campo que precisa de correção. |
| Fila de análise | Uma ação “Pegar a próxima”, seguida da busca, filtros e lista por espera e situação. Prazo da fila em resumo compacto. | Cada item mostra protocolo, loja, espera e situação. “Analisar” abre a ficha. Filtros avançados abrem sob demanda e fecham devolvendo o foco. |
| Ficha de análise | Fatos, documentos e decisão em três áreas. O parecer abre anexos ou trechos referenciados. Decisão e requisitos aparecem no mesmo espaço. | Navegação por Ficha, Documentos e Decisão. O cabeçalho conserva protocolo e etapa. O visor de documento abre em largura inteira. |
| Venda da loja | Próxima ação e prazo no topo, dados comerciais e passos de envio, aceite, entrada e entrega em ordem. | Botão correspondente à etapa vigente em destaque, seguido de condições aprovadas e histórico. Contato fica mascarado na escolha de canal. |
| Aceite do cliente | Coluna de leitura para identidade, conferência do contrato e assinatura, com resumo da compra. | Ações tocáveis em sequência. Captura orientada, estado de revisão e confirmação com protocolo e via assinada aparecem em etapas próprias. |

## Andamento da execução

| Frente | Entregue no código | Evolução que ainda exige trabalho ou homologação |
| --- | --- | --- |
| Navegação | Sete grupos no operador, cinco na loja, quatro abas no cliente e três na rua. Atalhos móveis, busca por teclado e retorno para o recorte autorizado. Ajuda da loja abre o tour sob demanda. | Acompanhar a descoberta de tarefas menos frequentes com perfis reais em homologação. |
| Ficha e crédito | Balcão com prioridades, responsável e prazo. Fila compacta, origem Rua e marcador empresa. Análise da empresa separa CNPJ, representante e comprovação de poderes. Venda mostra destino mascarado, validade e situação do aceite. | A distinção completa entre origens Balcão e Online em casos antigos depende de informação de origem persistida na solicitação. |
| Ótica | Composição comercial da compra e acompanhamento de laboratório e retirada. A análise e a ficha deixam os dados clínicos fora do crédito. | Conferir operação e comunicação com unidades piloto. |
| Pneus B2B | Catálogo por medida e aplicação, com índices de carga e velocidade e compatibilidade para veículo ou frota. A Rua cadastra empresa e representante na ficha nova e na ficha de oportunidade, com lista de documentos de representação. Pix e boleto emitidos para o CNPJ passaram pela confirmação e baixa no Asaas Sandbox. | Homologar o repasse concluído e o processamento de contestação com o provedor. |
| Matriz e filiais | Visão por unidade e revisão das permissões individuais antes de conceder ou salvar. A revisão mostra o que é acrescentado ou retirado em cada filial. | Validar a operação por papéis em uma rede de teste com acessos já concedidos e revogados. |
| Cliente e rua | Uma próxima ação principal no início do cliente, compras por mês, devolução de contexto e ajuda vinculada. Rua tem agenda em Hoje, Contatos e Ganhos, com protocolo de envio consultado no escopo da sessão. | Percorrer a jornada em aparelho físico com conexão instável. |
| Financeiro | Estados de aprovação, envio e revisão, chave Pix mascarada e comparação da ocorrência financeira selecionada. O sandbox confirmou baixa e tarifa de Pix e boleto B2B e registrou a criação e o cancelamento de uma transferência isolada. | Homologar a conclusão do repasse pela fila de pagamentos e a contestação pelo webhook. |
| Identidade no aceite | A captura de selfie existente ganhou estados de permissão, retomada e encerramento da câmera. A base do aceite associa a evidência à venda, ao signatário e ao hash da versão do contrato, com a exigência desativada por padrão. | Homologar a coleta, o vínculo com o desafio de captura, a revisão humana, o OCR e os pesos do modelo antes de habilitar a exigência. [Modelos UniFace](https://github.com/yakhyo/uniface/blob/main/docs/models.md) |
| Dados da loja | Cadastro oficial para consulta. O responsável da unidade atualiza telefone, e-mail e WhatsApp. A marca da ficha online é gerenciada em Divulgação. | Conferir o fluxo com as unidades piloto. |

A execução atual cobre as mudanças acima. O inventário de 218 rotas continua como referência para os acabamentos por tela.
