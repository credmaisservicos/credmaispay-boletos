# Sistema de design dos painéis

Regras para refazer as telas do operador, da loja, do cliente e da rua. Vale para quem implementa (pessoa ou agente). Antes de mexer numa tela, leia também `docs/design/regras-apple-hig.md`.

Abra o [catálogo visual](catalogo.html) no navegador para comparar exemplos com as folhas de estilo do app e alternar entre claro, escuro e alto contraste. Os exemplos usam dados fictícios. Para aprovar uma mudança de tela, confira também a rota real em pré-visualização.

## Direção

O CredMaisPay é crediário para lojas de bairro. O analista decide crédito o dia todo, a loja atende no balcão com o cliente na frente e o cliente quer saber quanto deve e como pagar. A interface precisa ser rápida de ler e transmitir confiança. Ela parece uma mesa de trabalho organizada, sem cara de site promocional.

- **Fundo cinza claro e cards brancos.** Branco e preto carregam a interface.
- **Preto só em peças pequenas:** botões principais, chip selecionado, contador, traço de gráfico e uma faixa fina de destaque (4px no topo do card mais importante). Nunca use card grande preto.
- **Azul (`--accent`) é detalhe raro:** ponto "ao vivo", período atual num gráfico e etapa atual. Não use azul em botão, link nem estado selecionado.
- **Vermelho (`--bad`)** marca atraso, risco e saldo baixo. Use em texto ou borda, nunca em fundo grande.
- **Tipografia:** Manrope em toda a interface. O número importante é grande (28–40px, peso 700, espaçamento −0,03em). Títulos de card têm 15px e peso 700. Texto de apoio usa 12–13px em `--muted`. Não use rótulos em caixa alta nem eyebrow acima de todo título.

## Tokens

Os tokens estão em `src/styles/tokens.css`. Use a variável do sistema para superfícies, texto e estados.

- Superfícies: `--canvas` (fundo), `--surface` (card), `--surface-soft` (campo, linha, raia).
- Texto: `--ink` e `--muted`.
- Detalhes: `--line`, `--accent` e `--bad`.
- Raio: card 20px, controle 12px, chip 999px.

## Kits prontos

- `src/styles/operator-bento.css`: `.ob-page`, `.ob-hello`, `.ob-grid`, `.ob-card`, `.ob-head`, `.ob-big`, `.ob-kpi`, `.ob-ticks`, `.ob-chip(s)`, `.ob-list`, `.ob-bars`, `.ob-cols/.ob-col`, `.ob-ghost`, `.ob-week`, `.ob-ring`, `.ob-hist`, `.ob-split`, `.ob-search`.
- `.ob-dark` virou card de destaque branco com faixa preta. O nome é histórico.
- `src/styles/operator-motion.css` traz as animações. `src/components/operator/count-up.tsx` faz o número que sobe.
- Os kits podem ser importados por qualquer painel. Para a loja e o cliente, importe-os no layout do painel, se ainda não estiverem lá.
- Use o componente `PageHeader` para cabeçalhos dos painéis. Ele mantém o título principal, a unidade ou data de referência e o grupo de ações no mesmo eixo. Adicione a trilha de navegação no início quando ela ajudar a voltar à lista, como em Importar produtos.
- Use `StatusBadge` quando o estado precisar ser lido durante a varredura de uma lista. Dê um nome explícito ao estado, como “Sem conta de recebimento”. A cor reforça o texto.
- Use `Field` para alinhar o rótulo e um controle na mesma célula. Aponte `htmlFor` para o `id` do controle e mantenha o texto de ajuda ligado por `aria-describedby` quando houver.
- Use `Notice` para informações e confirmações anunciadas durante o uso, como recuperar um rascunho. Use `ErrorNote` para uma falha de consulta.

## Como escolher o que aparece na tela

| Elemento | Quando usar | O que colocar |
| --- | --- | --- |
| **Card de ação** | Existe uma tarefa que vale destacar. | Motivo, consequência e um botão com verbo específico. Exemplo: conta de recebimento ausente e botão “Configurar recebimento”. |
| **Card de indicador** | Um total ajuda a decidir onde agir. | Nome da medida, valor e período. Se abre uma fila ou filtro, a navegação faz parte do card. |
| **Resumo de ficha** | A pessoa quer entender a situação de uma loja sem sair da listagem. | Identidade, um estado por dimensão relevante e a informação que explica a próxima ação. Contexto detalhado fica na ficha. |
| **Tabela ou lista** | A tarefa é comparar e localizar registros. | Campos que ajudam a escolher um item, busca e filtros próximos da lista. Valores comparáveis ficam alinhados. |
| **Estado da seção** | A consulta está carregando, vazia, indisponível ou em erro. | Feedback junto da área afetada e ação de recuperação quando houver. Zero e indisponível são estados diferentes. |

Em Lojas, mantenha independentes a situação do cadastro, o acesso, o recebimento e a cobrança. Por exemplo, “Ativa” e “Sem conta de recebimento” podem coexistir. Na visão geral, destaque a informação que explica a próxima ação. Use a ficha e o histórico para contexto e auditoria.

Na revisão visual, confira a tela inteira e o estado que motivou a mudança. Use conteúdo longo, valores reais de formatação e cenários típicos de produção com dados fictícios. Revise o foco, a ação principal e a leitura em larguras de celular e desktop nos temas do app. Registre o padrão escolhido neste guia quando ele puder ser reutilizado em outra tela.

## Tipos de tela

A tarefa principal orienta a composição da tela. Use o mesmo padrão em telas com tarefas equivalentes. Os tipos abaixo foram aprovados nas prévias.

1. **Fila de trabalho.** Medidor ou contador do prazo + lista viva (o "painel de embarque", com espera e SLA) + raias laterais. Exemplo: Fila de análise.
2. **Mesa de análise.** Barra de etapas + três painéis: fatos à esquerda, documento grande no centro, decisão fixa à direita. Exemplo: Em sequência.
3. **Lista densa com prévia lateral.** Funil ou resumo no topo + tabela com cabeçalho fixo + gaveta lateral ao clicar numa linha. Exemplo: Todas as solicitações.
4. **Lista de atenção.** Faixa de alerta + cartões por item + gráfico por categoria + linha do tempo. Exemplo: Restrições.
5. **Painel de dinheiro.** Valor grande que sobe + gráfico de linha que se desenha + tabela por loja + carteiras. Exemplo: Consultas.
6. **Cupons ou ofertas.** Cartões com picote e validade em barra. Exemplo: Pré-aprovado.
7. **Caixa de entrada.** Item mais urgente em destaque + colunas por tempo de espera + ações em cada item. Exemplo: Caixa de entrada.
8. **Quadro.** Colunas por prazo, com arrastar entre colunas e alternativa por botão. Exemplo: Fila de pendências.
9. **Agenda.** Faixa da semana + hoje e vencidos + próximos dias. Exemplo: Lembretes.
10. **Conversa.** Lista à esquerda, conversa à direita, respostas prontas, nota interna e anexos. Exemplos: Atendimento e Suporte.
11. **Configuração.** Menu de seções à esquerda + formulário com prévia ao vivo do efeito da mudança à direita + histórico de quem mudou o quê.
12. **Ficha (perfil).** Cabeçalho com identidade e situação + abas + linha do tempo + ações principais fixas.
13. **Relatório.** Filtros de período fixos + um gráfico principal grande + quebras menores + exportar.
14. **Assistente em etapas.** Etapas numeradas (aqui a numeração é real) + resumo ao lado + revisão antes de enviar.

## Largura e alinhamento das tarefas

Use [`task-layout.css`](../../src/styles/task-layout.css) em qualquer painel. O cabeçalho, o formulário, a revisão e os erros começam no mesmo eixo. Em páginas mistas, a tarefa pode ter largura limitada e a tabela começa no mesmo eixo, com filtros e exportação junto dos resultados.

| Composição | Como aplicar |
| --- | --- |
| Formulário com revisão | Use `.task-workspace` para limitar a área a 72 rem, `.task-fields` para a grade de campos e `.task-review` para mostrar validações, total e ação logo após as escolhas. Use `.is-compact` com `.task-workspace` para cadastros simples, limitados a 44 rem. |
| Tarefa com prévia ou apoio | Coloque `.task-split` dentro de `.task-workspace`. A lateral tem largura de 17 a 21 rem e se alinha ao topo. As duas colunas aparecem quando o contêiner oferece pelo menos 50 rem e há conteúdo nas duas. Em contêineres menores, o apoio vem depois do conteúdo principal. |
| Tabela, fila ou comparação | Use a largura disponível para as colunas que ajudam a comparar. Deixe a rolagem horizontal no contêiner da tabela. Em fluxos de lista e detalhe, a seleção da linha deve explicar o painel ao lado. |
| Confirmação de uma etapa | Use a mesma largura da etapa anterior. Ao trocar de estado depois de uma ação, encaminhe o foco ao título do resultado ou à próxima ação aplicável. |

**Revisão de cada módulo.** Confira lado a lado 320 px, 390 px e desktop largo. Teste também com a barra lateral aberta, o que reduz o espaço real. Percorra a tarefa com Tab, selecione uma opção longa, provoque um erro de validação e confira o resultado e a ação principal. Quando a interface depende de permissões, valide a versão com e sem as ações. Em documentos, confira a impressão.

**Aplicação inicial.** Consultas no Operador e na Loja, Cobranças em lote, Avisos a clientes, Comunicados, Mensagens automáticas, cadastros de loja, cadastro e edição de clientes, revisão e resumo da solicitação, confirmação de contrato público.

**Validação da primeira aplicação.** A prévia de Consultas usou o componente React e as folhas de estilo do projeto com dados fictícios. No Chrome, conferiu-se a largura em 320, 390 e 1674 px, tema escuro, ordem dos campos, foco do atalho de revisão, exigência de CEP, total e bloqueio por saldo. Falta a homologação das rotas autenticadas e das telas que receberam o padrão de duas colunas.

**Próximas revisões**

1. **Operador.** Verificar a navegação Fechamento ↔ Ficha da loja e Repasses ↔ Relatórios. Os pares compartilham classes CSS globais. Se o estilo de uma tela afetar a outra, escopar os seletores à rota.
2. **Loja e Unidades.** Usar um só contêiner de página na Conta. Aproximar o total do botão de confirmação em Vendas pagas. Conferir o cadastro de unidade nas larguras estreitas e preservar a área de comparação entre filiais.
3. **Cliente, Rua e páginas públicas.** Em atendimento, Pix e aceite do contrato, verificar se o foco chega ao resultado após a ação. Conferir a largura do painel de confirmação e o alinhamento dos cabeçalhos de diálogos no celular.

## Movimento

- **Um momento orquestrado por tela, ao carregar.** O número principal sobe, o gráfico principal se desenha ou o medidor enche. Não anime cada card ao mesmo tempo.
- **Movimento em resposta a uma ação é bem-vindo:** abrir uma gaveta, confirmar, desfazer, arrastar.
- **Movimento constante só para o que está vivo:** o ponto "ao vivo" e o prazo estourando.
- Tudo para quando o sistema pede menos movimento (os kits já fazem isso).

## Estados vazios

A tela vazia mantém o layout inteiro, com zeros, e diz em uma frase o que vai aparecer ali e qual o próximo passo, com um botão para ele. Nunca use dado inventado. Exemplos de visual (como na prévia) ficam só nas prévias, nunca no app.

Use `EmptyState` em seções em que a consulta terminou com sucesso e o recorte ficou vazio. Nas Antecipações, a mensagem indica quando os envios aparecem. Em Conciliação, ela informa que a página de avisos está vazia. Quando uma consulta falha e pode ser repetida, use `ErrorNote` com `retry`.

## Texto

- Fale como o usuário fala. "Pagamentos à loja" em vez de "payout". O botão diz o que acontece ("Registrar decisão", "Enviar Pix").
- Erro diz o que houve e o que fazer, sem pedir desculpas.
- Uma palavra por conceito no app inteiro: antecipação, solicitação, ficha.

## Qualidade mínima de cada tela

- Sem rolagem lateral em 1366px e em 390px.
- Nenhum card com espaço vazio grande sobrando (diferença maior que ~120px entre colunas vizinhas).
- Alvos de toque com pelo menos 44px. Foco visível. Labels em todo campo.
- Nada de caixa dentro de caixa (campo com borda dentro de pílula com borda), botão deformado, texto quebrando em chip, texto branco no branco.
- Toda ação existente continua funcionando: formulários, permissões (`requireRole`/`requireOperator` + checagem na action), erros e mensagens de sucesso.
- A decisão de crédito é humana. IA e sinais só sugerem.
- Lint, tipos e testes passam. Teste novo para regra nova.
