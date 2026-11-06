# CredMaisPay — auditoria de frontend, experiência e design

Data: 6 de novembro de 2026. Base: commit `2d3b384729bf2f6cba27ac86ac69e99c70cbaaeb`.

## Conclusão

O produto tem uma boa estrutura funcional e já incorpora navegação móvel, pagamentos, acompanhamento de vendas e suporte. O próximo avanço deve unir **informação confiável, tarefas mais curtas e consistência visual**. Há falhas de interface que podem apresentar condições, saldos ou estados incorretos; elas precisam vir antes do acabamento.

A direção recomendada é uma interface financeira clara: azul da marca como destaque, superfícies neutras, texto confortável, uma ação principal por contexto e detalhes disponíveis por expansão. A inspiração Apple deve orientar hierarquia, previsibilidade e acessibilidade. Para a versão Android, o comportamento de navegação, os controles e as áreas de toque também precisam respeitar a plataforma.

### Como a análise foi feita

- Inventário das áreas: 16 arquivos de página do cliente, 47 da loja e 62 do operador, além das entradas públicas e componentes compartilhados. Esses números são de arquivos `page.tsx`, não de telas integralmente verificadas em execução.
- Leitura aprofundada dos fluxos mais importantes: entrada, consulta de parcelas, pagamento, compra/contrato, solicitação/documentos, venda, repasses, análise e cobrança.
- Revisão de estilos, estados, navegação, componentes, formulários e consultas que determinam o que a interface apresenta.
- Uso do mapa de código existente como orientação; achados conferidos no código atual.
- Hipóteses de uso: cliente pelo celular, vendedor atendendo no balcão e operador alternando entre solicitações. Não foi presumido um volume medido de usuários.
- Revisão estática. A leitura da prévia pelo navegador falhou na ferramenta de controle. Não houve reprodução visual, teste em aparelho, leitor de tela, medição de desempenho ou execução de testes automatizados.
- O código do aplicativo e a produção não foram alterados nesta auditoria. Este documento contém propostas.

**Prioridades:** P1 = corrigir primeiro pelo impacto na tarefa; P2 = corrigir na próxima entrega; P3 = refinamento após a base. “Confirmado no código” não significa que o cenário foi reproduzido no navegador.

## O que preservar

| Área | Base existente que vale manter |
|---|---|
| Cliente | Quatro abas, próximo pagamento em destaque, busca de compras, filtros na URL, recibos e contratos acessíveis. |
| Pagamento | Geração no servidor, carregamento/erro, alternativa à cópia automática e confirmação de recebimento. |
| Loja | Pendências na home, indicadores recolhidos, rascunho da ficha, checklist de documentos e envio por outro celular. |
| Operador | Fila com cartões móveis, paginação, responsável pela solicitação e condições calculadas antes da decisão humana. |
| Acessibilidade | Foco visível, links para pular conteúdo, áreas seguras, campos móveis maiores e redução de movimento em áreas relevantes. |
| App instalado | Detecção de execução instalada para ocultar a oferta de instalação. O resultado no Android físico ainda deve ser conferido. |

## Correções prioritárias — confirmadas no código

### 1. P1 — Trocar a solicitação pode manter os valores do cliente anterior

**Onde:** `src/app/operador/analise/page.tsx:88`, `:124`; `src/components/decision-form.tsx:49`, `:67`.

**Problema:** “Próxima” altera o parâmetro `id`, mas o formulário permanece na mesma posição, sem uma chave por solicitação. Os campos usam estado inicializado pelas propriedades. O identificador enviado muda, enquanto valor, entrada, parcelas, taxa, motivo e tipo de decisão podem continuar com o conteúdo anterior.

**Cenário:** passar de uma proposta de R$ 1.000 em 4 vezes para outra de R$ 2.000 em 8 vezes. A ficha B pode receber condições que estavam sendo editadas na ficha A.

**Correção mínima:** identificar `DecisionForm` por `application.id`; reiniciar também o visualizador de documentos ao trocar de solicitação. O comportamento de preservação e reinicialização por chave é documentado pelo [React](https://react.dev/learn/preserving-and-resetting-state).

### 2. P1 — O detalhe da compra pode mostrar saldo zero com acordo aberto

**Onde:** `src/app/cliente/(app)/compras/[saleId]/page.tsx:30`, `:69`; `src/lib/customer/session.ts:113`.

**Problema:** o resumo soma somente as parcelas originais que não foram renegociadas. Exclui entrada pendente e parcelas do acordo. Uma compra totalmente renegociada pode mostrar “R$ 0 em aberto”, embora ainda tenha pagamentos devidos.

**Correção mínima:** reutilizar `openItems`, filtrando pela compra, como a listagem já faz. O progresso deve acompanhar o acordo vigente e identificar separadamente o histórico original. Isso evita mensagens financeiras contraditórias dentro do mesmo app.

### 3. P1 — O botão de pagamento por link usa cores sem definição

**Onde:** `src/app/pagar/[token]/page.tsx:52`; `src/app/globals.css:1069`, `:1091`; `src/app/cliente/(app)/installment-pix.tsx:42`.

**Problema:** a página pública usa `.portal-page`, enquanto os botões dependem de variáveis definidas apenas em `.capp` e `.capp-login`. No contexto claro do portal, o botão primário fica com texto branco e declaração de fundo inválida, sobre um cartão branco.

**Correção mínima:** fornecer os tokens de pagamento no portal, ou tornar o componente independente do contêiner. Conferir as cores efetivamente renderizadas depois. O risco é o cliente receber um link de cobrança e não conseguir identificar a ação de pagar.

### 4. P1 — A comparação de parcelas oferece condições fora do limite da loja

**Onde:** `src/components/application-form.tsx:418`, `:436`.

**Problema:** o seletor respeita `maxInstallments`, mas os atalhos de comparação usam limite fixo de 48. Uma loja limitada a 6 parcelas pode receber uma alternativa de 9 vezes. O cálculo muda para uma opção que não existe no seletor e que a regra do banco rejeita.

**Correção mínima:** usar o limite da loja em todos os caminhos: comparação, preenchimento inicial e recuperação do rascunho. A simulação apresentada no balcão deve corresponder ao que pode ser enviado.

### 5. P2 — Recuperar a ficha não restaura a frequência de pagamento

**Onde:** `src/components/application-form.tsx:171`, `:180`, `:419`.

**Problema:** a recuperação altera controles diretamente e restaura alguns estados, mas não atualiza `paymentFrequency`. Uma proposta semanal pode retornar ao estado mensal, alterando taxa e estimativa.

**Correção mínima:** restaurar a frequência validada junto aos outros estados controlados. Exibir o resumo da ficha recuperada para que o vendedor confira as condições antes de continuar.

### 6. P2 — O checklist pode indicar contrato concluído quando ele está ausente

**Onde:** `src/app/loja/solicitacoes/[id]/page.tsx:193`, `:194`; `src/components/store/next-step-card.tsx:12`.

**Problema:** `contractRow?.status !== "pending"` também é verdadeiro quando não existe contrato ou quando ele está cancelado. A verificação do código no checklist também não usa a mesma validade de 24 horas exigida no aceite.

**Correção mínima:** considerar o contrato concluído apenas com estado aceito; representar ausência/cancelamento como uma pendência explícita. Enquanto o aceite estiver pendente, usar a mesma regra de validade do código. O vendedor deve ver o próximo passo real, sem uma confirmação prematura de “Tudo pronto”.

### 7. P2 — A espera pelo Pix continua prometendo atualização após parar de consultar

**Onde:** `src/app/cliente/(app)/pix-poll.tsx:7`, `:15`, `:20`; `src/app/cliente/(app)/installment-pix.tsx:31`.

**Problema:** a consulta para após 15 minutos, mas a mensagem continua dizendo que a tela atualiza sozinha. Ao voltar do banco depois desse prazo, não há retomada por visibilidade. O estado pronto também não oferece nova geração quando o código expira.

**Correção mínima:** consultar ao retornar ao app, oferecer “Verificar pagamento” e apresentar estado expirado com ação adequada. A confirmação deve depender da resposta do sistema, nunca de uma simulação visual de sucesso.

### 8. P2 — “Aumentar texto” pode diminuir os valores mais importantes

**Onde:** `src/styles/cliente-home.css:73`, `:74`, `:156`; `src/app/cliente/(app)/font-size.tsx:27`.

**Problema:** a regra genérica de `1.08em` substitui tamanhos específicos de `strong`, `span` e outras tags. O valor principal perde sua escala de 32–42 px e passa a depender do tamanho de texto do contêiner. Aninhamentos também acumulam aumentos.

**Correção mínima:** ampliar uma escala explícita de texto, preservando títulos e valores. Critério de aceite: nenhuma informação importante pode ficar menor quando a pessoa ativa texto grande. Dimensões finais precisam ser verificadas visualmente.

### 9. P2 — Ocultar valores esconde contexto e deixa quantias visíveis

**Onde:** `src/app/globals.css:1524`; `src/app/cliente/(app)/compras/[saleId]/page.tsx:107`; `src/app/cliente/(app)/bundle-pix.tsx:33`.

**Problema:** o seletor borra todos os textos auxiliares de linhas, incluindo loja, descrição e vencimento. Quantias inseridas em frases de quitação, juros e Pix conjunto continuam legíveis.

**Correção mínima:** marcar cada quantia com uma classe específica, reutilizando a marcação já existente. Manter contexto e datas visíveis. Definir também como a preferência deve ser anunciada ao leitor de tela; o efeito visual de desfoque, sozinho, não define esse comportamento.

### 10. P2 — Os cartões mensais levam a totais de outro período

**Onde:** `src/app/cliente/(app)/inicio/page.tsx:65`, `:66`; `src/app/cliente/(app)/pagamentos/payment-history.tsx:12`.

**Problema:** “Pago no mês” abre o histórico completo e “A vencer no mês” abre todas as parcelas futuras. O usuário toca para conferir um valor e encontra outro recorte.

**Correção mínima:** transportar o mês na URL. O histórico já suporta `periodo=AAAA-MM`; o filtro de parcelas futuras deve usar o mesmo intervalo. Título, soma, lista e endereço precisam representar o mesmo conjunto.

### 11. P2 — O tema escolhido não é restaurado ao abrir diretamente o início do cliente

**Onde:** `src/components/theme-toggle.tsx:13`; `src/app/cliente/(app)/mais/page.tsx:50`; `src/app/cliente/(app)/layout.tsx:26`; `src/app/layout.tsx:13`.

**Problema:** a leitura da preferência está dentro do botão de tema. No cliente, esse botão só monta na página Conta. Depois de escolher escuro e recarregar diretamente o início, o documento nasce sem o tema salvo; ele volta a ser aplicado ao visitar Conta.

**Correção mínima:** inicializar a aparência no layout comum, separando essa responsabilidade do botão. Oferecer opções explícitas “Sistema”, “Claro”, “Escuro” e “Alto contraste”, com o estado selecionado visível. Conferir também a cor da barra do navegador/app.

### 12. P2 — Exportar repasses ignora a busca por cliente ou protocolo

**Onde:** `src/app/loja/repasses/page.tsx:27`; `src/app/loja/repasses/exportar/route.ts:28`.

**Problema:** a tela usa `q`, mas o link do CSV não o transporta e a rota não resolve essa busca. O vendedor filtra um cliente e recebe um arquivo com outros clientes no mesmo período.

**Correção mínima:** encaminhar a busca e reutilizar `findPayoutSaleIds` na exportação. Identificar o período e os filtros no contexto do download. O arquivo deve corresponder ao recorte anunciado na tela.

### 13. P2 — Registrar contato pode voltar à cobrança sem sucesso nem erro

**Onde:** `src/app/operador/cobranca-hoje/page.tsx:52`, `:116`; `src/app/actions/operations.ts:119`, `:126`, `:128`.

**Problema:** a ação devolve `erro=contato` ou `contato=1`, mas a página não apresenta esses resultados. “Prometeu pagar” sem data passa pelo formulário e é rejeitado no servidor sem explicação na volta.

**Correção mínima:** mostrar sucesso e erro próximos à tarefa; tornar a data obrigatória quando necessária e preservar os dados para correção. Sem esse retorno, o operador pode repetir um registro ou acreditar que o combinado foi salvo.

### 14. P2 — Indisponibilidade aparece como zero ou ausência de vendas

**Onde:** `src/app/operador/relatorios/page.tsx:40`, `:60`, `:73`, `:93`.

**Problema:** o erro da consulta de safras é descartado. A ausência de resposta vira “Nenhuma venda”. Em outra consulta financeira há aviso, mas os indicadores continuam com R$ 0 e “Nenhum movimento”.

**Correção mínima:** separar carregando, vazio, disponível e indisponível por seção. Exibir “Não foi possível carregar” com nova tentativa no lugar do indicador afetado. Zero deve representar um resultado válido, não uma falha de consulta.

### 15. P2 — Recuperação de senha confirma uma solicitação que pode ter falhado

**Onde:** `src/app/recuperar-senha/recover-form.tsx:20`.

**Problema:** somente a resposta 429 recebe tratamento específico; outras falhas entram no estado enviado. Uma indisponibilidade pode esconder o formulário e orientar o usuário a esperar um link que não foi solicitado com sucesso.

**Correção mínima:** manter a mensagem neutra sobre a existência da conta, mas distinguir falha operacional. Preservar o formulário e oferecer nova tentativa. A neutralidade da autenticação não exige confirmar um envio malsucedido.

### 16. P2 — Alguns campos secundários não têm identificação estável

**Onde:** `src/app/loja/clientes/[id]/page.tsx:62`; `src/app/loja/solicitacoes/[id]/page.tsx:294`; `src/app/loja/page.tsx:207`.

**Problema:** nota do cliente, seleção de vendedor e comentário do NPS dependem de placeholder ou contexto visual sem rótulo associado. Depois de preencher, a orientação pode desaparecer; a identificação para tecnologia assistiva fica incompleta.

**Correção mínima:** adicionar rótulos associados; agrupar pergunta e alternativas quando necessário. Aplicar o padrão aos formulários secundários durante a revisão, sem presumir que os campos principais já cobrem toda a acessibilidade.

## Melhorias de organização e design — validar em protótipo e aparelho

### 17. P2 — Adaptar as tarefas financeiras ao celular

**Onde:** `src/app/loja/repasses/page.tsx:85`; `src/app/loja/solicitacoes/[id]/page.tsx:262`; `src/app/operador/cobrancas/page.tsx:115`; `src/app/operador/analise/page.tsx:98`.

**Base observada:** repasses usam tabela mínima de 720 px; parcelas da loja, 540 px; cobranças do operador, 1.080 px. Na análise móvel, o documento vem antes do contexto e ocupa grande parte da altura disponível.

**Proposta:** manter tabelas no desktop e criar linhas/cartões móveis com identidade, valor, situação e ação juntos. Comissão, dados complementares e histórico abrem em detalhes. Na análise, mostrar primeiro um resumo curto e atalhos para documentos e decisão. Assim a pessoa não precisa memorizar o cliente enquanto procura uma ação fora da primeira vista.

### 18. P2 — Colocar a obrigação atual antes do histórico no cliente

**Onde:** `src/app/cliente/(app)/compras/[saleId]/page.tsx:79`, `:92`, `:129`, `:143`; `src/app/cliente/(app)/inicio/page.tsx:96`.

**Base observada:** produto/loja e linha do tempo precedem parcelas; parcelas originais precedem o acordo vigente. Na home, algumas propostas que precisam de resposta ficam após compras, avisos e pré-aprovação.

**Proposta:** próximo pagamento ou acordo ativo no topo do detalhe. Contrato pendente e proposta que exige resposta entram em “Precisa da sua atenção”. Histórico, condições originais e dados da loja ficam em seções expansíveis. Preservar o acesso completo, com prioridade clara para a tarefa atual.

### 19. P2 — Transformar a ficha longa em uma jornada com progresso

**Onde:** `src/components/application-form.tsx:363`, `:391`, `:452`, `:487`.

**Base observada:** já existem seções numeradas e rascunho, mas o vendedor percorre muitos dados e anexos sem um indicador real de completude e uma revisão final organizada.

**Proposta:** “Cliente → Proposta → Documentos → Revisão”. Começar reaproveitando as seções: recolher as concluídas, indicar pendências e permitir edição a partir do resumo. Manter o rascunho e o aviso ao sair. Um assistente de telas separadas só deve ser adotado se trouxer ganho comprovado no atendimento.

### 20. P2 — Consolidar tipografia, densidade e componentes visuais

**Onde:** `src/app/globals.css:29`, `:41`, `:800`, `:1069`; `src/styles/cliente-home.css:139`, `:147`; `src/styles/loja-mobile.css:14`, `:165`.

**Base observada:** o CSS global tem 1.874 linhas e 49 expressões distintas de tamanho de fonte, além das folhas por área. Há famílias tipográficas diferentes, abas de 10–11 px e regras sucessivas sobrescrevendo o mesmo componente. A quantidade é um sinal de manutenção, não uma medição de lentidão ou prova de defeito visual em todas as telas.

**Proposta:** estabelecer uma escala pequena de texto, espaçamento, raio, cor e elevação; aplicá-la gradualmente aos componentes já existentes. Separar a densidade de trabalho do operador da leitura móvel do cliente. O caso das cores do portal demonstra por que componentes compartilhados precisam de tokens disponíveis em todos os lugares onde são usados.

## Direção visual proposta

### Linguagem visual

| Elemento | Proposta inicial | Critério prático |
|---|---|---|
| Fundo | Cinza muito claro; superfícies brancas; equivalentes próprios no escuro | Separação clara entre conteúdo e fundo. |
| Cor principal | Azul CredMaisPay nas ações e seleção | Uma ação dominante por bloco; cor não é o único indicador de estado. |
| Tipografia | Fonte do sistema; corpo de 16 px como referência móvel; apoio 13–14; títulos 28–32 | Leitura confortável e ampliação sem corte. Os valores são metas de projeto, não medidas já validadas. |
| Valores | Números alinhados e dígitos de largura uniforme | Conferir parcelas, saldo e repasse com menos esforço. |
| Espaçamento | Escala 4, 8, 12, 16, 24 e 32 | Ritmo consistente, com grupos relacionados próximos. |
| Cartões | Raio de 16–20 px; borda sutil; sombra discreta quando necessária | Agrupamento por tarefa, sem empilhar caixas decorativas. |
| Botões | Ação principal com altura de 48–52 CSS px como alvo inicial | Ajustar ao dispositivo e validar alvos reais no Android. |
| Ícones | Manter a biblioteca existente; tamanhos e espessura consistentes | Ícone acompanhado de texto em destinos e ações importantes. |
| Transparência | Restrita a elementos de navegação, com alternativa opaca | Conteúdo financeiro legível sobre qualquer fundo. |
| Movimento | Transições curtas e discretas, respeitando a preferência do usuário | Mudança de estado compreensível e interrupção possível. |

As referências de [acessibilidade da Apple](https://developer.apple.com/design/human-interface-guidelines/accessibility) orientam leitura e interação adaptáveis. As [orientações Android](https://developer.android.com/design/ui/mobile/guides/foundations/accessibility) também devem orientar o aplicativo distribuído na Play Store; a referência Android para toque é 48 dp, unidade diferente de CSS px.

### Cliente: organização desejada por tela

| Tela | Ordem recomendada | Ação principal |
|---|---|---|
| Início | Saudação breve → pagamento prioritário → pendências acionáveis → resumo mensal → compras recentes | Pagar a obrigação selecionada. |
| Pagamentos | Filtro e período → total correspondente → lista compacta → detalhe da parcela | Pagar, verificar recebimento ou abrir recibo, conforme o estado. |
| Detalhe do pagamento | Compra/loja e vencimento → valor atualizado e composição → Pix/boleto → instrução e confirmação | Copiar Pix no mesmo celular; QR disponível como alternativa. |
| Compras | Busca → Em andamento/Concluídas → produto, loja, situação e progresso | Abrir a compra. |
| Detalhe da compra | Situação e saldo correto → próximo pagamento/acordo → contrato pendente → histórico e condições | Resolver a próxima pendência. |
| Conta | Perfil → notificações e texto/aparência → segurança → documentos e suporte | Ajustar uma preferência sem perder orientação. |
| Atendimento | Escolher assunto → contexto da compra → acompanhar pedido existente | Enviar ou responder ao atendimento certo. |

Manter **Início · Pagamentos · Compras · Conta**. As recomendações de [tab bars da Apple](https://developer.apple.com/design/human-interface-guidelines/tab-bars) apoiam destinos principais claros, rótulos e estabilidade. Ofertas comerciais podem permanecer em seções secundárias; uma oferta que exige resposta deve aparecer junto às pendências.

### Loja: organização desejada por tela

| Tela | Ordem recomendada | Ação principal |
|---|---|---|
| Início | Nova solicitação → aguardando ação da loja → análise em andamento → resumo financeiro permitido ao perfil | Iniciar ou retomar atendimento. |
| Solicitações | Busca → filtros de situação → cliente, valor, etapa e responsável | Continuar o próximo passo. |
| Nova solicitação | Cliente → Proposta → Documentos → Revisão | Avançar com dados preservados e erros junto aos campos. |
| Detalhe | Etapa atual → próxima ação → documentos/decisão → histórico | Corrigir documento, concluir venda ou obter aceite conforme o caso. |
| Clientes | Busca por nome/CPF → resumo → compras e observações | Encontrar o cliente e retomar sua jornada. |
| Repasses | Disponível/Enviado com escopo claro → filtros → cartões → detalhe bruto/comissão/líquido | Conferir e exportar o mesmo recorte. |
| Menu | Operação → Financeiro → Gestão → Ajuda; busca próxima do topo | Encontrar módulos secundários sem percorrer uma lista extensa. |

Preservar as permissões por perfil. A apresentação do financeiro deve deixar claro que o pagamento do cliente é administrado pela CredMaisPay e o repasse é o recebimento da loja.

### Operador: organização desejada

- **Fila:** preservar paginação, prioridade, responsável e cartões móveis. Manter filtros e contexto ao abrir e voltar de uma solicitação.
- **Análise desktop:** documentos e proposta simultâneos; decisão com resumo de condições e identidade sempre claros.
- **Análise mobile:** resumo curto → documentos → decisão, com navegação direta entre seções. Reiniciar todos os estados específicos ao trocar a solicitação.
- **Cobrança:** identidade, obrigação e ação no mesmo bloco; retorno local após registrar contato. Envio, registro de contato e baixa precisam ter textos e estados distintos.
- **Relatórios:** período e escopo visíveis; indisponibilidade por seção; tabela detalhada acessível; gráficos acompanhados de valores e rótulos.

## Estados que precisam de um padrão único

| Estado | Apresentação proposta |
|---|---|
| Carregando | Estrutura semelhante ao conteúdo esperado e mensagem acessível. |
| Vazio real | Explicação específica e próximo passo útil. |
| Busca sem resultado | Mostrar o termo/filtro e oferecer limpeza. |
| Falha parcial | Indicar a seção afetada, preservar o restante e permitir repetir. |
| Salvando | Botão com texto de progresso e proteção contra reenvio, ligado à operação real. |
| Sucesso | Confirmar o que ocorreu e mostrar a próxima ação. |
| Sem conexão | Explicar quais dados podem estar desatualizados e retomar a consulta ao reconectar. |
| Pix expirado | Informar expiração e permitir obter um código válido. |
| Sem permissão | Explicar a disponibilidade para o perfil sem expor dados de outra função. |

Rótulos, foco, mensagens assíncronas e navegação devem seguir um padrão verificável, conforme as [Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md). A presença de alguns recursos acessíveis no código não substitui a avaliação com teclado e leitor de tela.

## Sequência de execução recomendada

| Etapa | Entrega | Pontos |
|---|---|---|
| 1 — Confiabilidade da tarefa | Separar estado por cliente, corrigir saldo, botão do portal, condições permitidas, rascunho e checklist | 1–6 |
| 2 — Retorno e continuidade | Corrigir espera do Pix, preferências, recortes, exportação, mensagens e estados de falha | 7–16 |
| 3 — Organização móvel | Cartões financeiros, prioridade da obrigação, progresso da ficha e busca/menu | 17–19 e organização por tela |
| 4 — Consistência visual | Aplicar escala e componentes às jornadas principais, depois às áreas auxiliares | 20 |

Usar os componentes e regras existentes como ponto de partida. Não é necessária uma troca de framework ou de biblioteca visual para executar esta proposta. A consolidação deve ocorrer por jornada, evitando uma reescrita global simultânea.

## Critérios de validação para a implementação futura

Estes são critérios propostos; **não foram executados nesta auditoria**.

- Conferir larguras móveis de 360, 390 e 412 CSS px, tablet e desktop; orientação horizontal e teclado aberto.
- Aumentar texto e zoom: valores, títulos, rótulos e ações devem continuar legíveis e alcançáveis.
- Validar tema claro, escuro e alto contraste desde a abertura direta de cada rota.
- Percorrer as jornadas com teclado e TalkBack; verificar ordem e retorno de foco em menus e diálogos.
- Confirmar áreas de toque, contraste efetivo e ausência de sobreposição por barras fixas.
- Cobrir compra nova, quitada, cancelada, entrada pendente, contrato pendente e acordo ativo.
- Voltar do app do banco antes e depois do prazo de consulta e após expiração do Pix.
- Conferir que um filtro produz o mesmo total no cartão, lista, detalhe pertinente e CSV.
- Verificar estados vazio, carregando, offline, falha parcial e recuperação; nunca mostrar zero por falta de resposta.
- Medir tempo de primeira apresentação e resposta às interações em aparelho Android comum. Só então priorizar otimizações com base nas medições.
- Conferir o app instalado: oferta de instalação oculta, botão Voltar do Android, abertura de links, arquivos e atualização do conteúdo.

## Cobertura e limites finais

**Cliente aprofundado:** autenticação, shell, início, pagamentos/histórico, Pix/boleto/quitação, lista e detalhe de compras, contratos/propostas, conta, documentos, atendimento, segurança, erro/loading e link público.

**Loja aprofundada:** início, solicitações/filtros, ficha/rascunho/documentos, envio por celular, acompanhamento/conclusão, repasses/CSV, recebíveis e clientes. Produtos, treinamento, divulgação, equipe e suporte foram mapeados, mas não revisados integralmente.

**Operador aprofundado:** fila, análise sequencial, ficha completa, cobrança, relatórios e autenticação. Houve leitura adicional e varredura estrutural de vendas, lojas, equipe, configurações, repasses, conciliação e atendimento; nem todo formulário administrativo foi lido integralmente.

**Não verificado:** renderização real, métricas de contraste/desempenho, funcionamento em aparelho instalado, integrações de banco/push/WebAuthn em produção e cada estado de todos os módulos. Simulação, lojas parceiras, finanças pessoais, indicação e equipe de rua precisam de uma rodada visual específica. A análise não conclui que integrações estejam ausentes apenas por menções antigas na documentação.

**Veredito:** priorizar a correção das informações e transições críticas; em seguida, organizar as jornadas móveis e consolidar a linguagem visual. A base existente permite essa evolução de forma incremental.
