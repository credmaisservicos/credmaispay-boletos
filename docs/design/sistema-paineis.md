# Sistema de design dos painéis

Regras para refazer as telas do operador, da loja, do cliente e da rua. Vale para quem implementa (pessoa ou agente). Antes de mexer numa tela, leia também `docs/design/regras-apple-hig.md`.

## Direção

O CredMaisPay é crediário para lojas de bairro. O analista decide crédito o dia todo, a loja atende no balcão com o cliente na frente e o cliente quer saber quanto deve e como pagar. A interface precisa ser rápida de ler e transmitir confiança. Ela parece uma mesa de trabalho organizada, sem cara de site promocional.

- **Fundo cinza claro e cards brancos.** Branco e preto carregam a interface.
- **Preto só em peças pequenas:** botões principais, chip selecionado, contador, traço de gráfico e uma faixa fina de destaque (4px no topo do card mais importante). Nunca use card grande preto.
- **Azul (`--accent`) é detalhe raro:** ponto "ao vivo", período atual num gráfico e etapa atual. Não use azul em botão, link nem estado selecionado.
- **Vermelho (`--bad`)** marca atraso, risco e saldo baixo. Use em texto ou borda, nunca em fundo grande.
- **Tipografia:** Manrope em toda a interface. O número importante é grande (28–40px, peso 700, espaçamento −0,03em). Títulos de card têm 15px e peso 700. Texto de apoio usa 12–13px em `--muted`. Não use rótulos em caixa alta nem eyebrow acima de todo título.

## Tokens

Os tokens estão em `src/styles/skin.css`. Use sempre a variável, nunca a cor fixa.

- Superfícies: `--canvas` (fundo), `--surface` (card), `--surface-soft` (campo, linha, raia).
- Texto: `--ink` e `--muted`.
- Detalhes: `--line`, `--accent` e `--bad`.
- Raio: card 20px, controle 12px, chip 999px.

## Kits prontos

- `src/styles/operator-bento.css`: `.ob-page`, `.ob-hello`, `.ob-grid`, `.ob-card`, `.ob-head`, `.ob-big`, `.ob-kpi`, `.ob-ticks`, `.ob-chip(s)`, `.ob-list`, `.ob-bars`, `.ob-cols/.ob-col`, `.ob-ghost`, `.ob-week`, `.ob-ring`, `.ob-hist`, `.ob-split`, `.ob-search`.
- `.ob-dark` virou card de destaque branco com faixa preta. O nome é histórico.
- `src/styles/operator-motion.css` traz as animações. `src/components/operator/count-up.tsx` faz o número que sobe.
- Os kits podem ser importados por qualquer painel. Para a loja e o cliente, importe-os no layout do painel, se ainda não estiverem lá.

## Tipos de tela

Cada tela escolhe o tipo que serve ao trabalho dela, e telas vizinhas não repetem o mesmo molde. Os tipos abaixo foram aprovados nas prévias.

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

## Movimento

- **Um momento orquestrado por tela, ao carregar.** O número principal sobe, o gráfico principal se desenha ou o medidor enche. Não anime cada card ao mesmo tempo.
- **Movimento em resposta a uma ação é bem-vindo:** abrir uma gaveta, confirmar, desfazer, arrastar.
- **Movimento constante só para o que está vivo:** o ponto "ao vivo" e o prazo estourando.
- Tudo para quando o sistema pede menos movimento (os kits já fazem isso).

## Estados vazios

A tela vazia mantém o layout inteiro, com zeros, e diz em uma frase o que vai aparecer ali e qual o próximo passo, com um botão para ele. Nunca use dado inventado. Exemplos de visual (como na prévia) ficam só nas prévias, nunca no app.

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
