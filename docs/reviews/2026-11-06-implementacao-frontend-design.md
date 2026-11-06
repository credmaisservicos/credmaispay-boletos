# Implementação da auditoria de frontend e design

Implementação dos 20 pontos de `2026-11-06-auditoria-frontend-design.md`, nas jornadas do cliente, loja e operador. As alterações usam os componentes existentes e preservam permissões, regras de crédito e valores em centavos.

## Entregas

| Pontos | Alteração |
|---|---|
| 1 | Formulário de decisão e visualizador reiniciam ao trocar a solicitação. |
| 2 | Saldo e progresso da compra consideram entrada e acordo vigente. |
| 3 | Portal de pagamento recebe tokens globais para botões e superfícies nos temas disponíveis. |
| 4–6 | Limite de parcelas respeitado em comparação, produto e rascunho; frequência restaurada; checklist exige contrato aceito e confirmação válida. |
| 7 | Pix oferece consulta manual, retomada ao voltar ao app, pausa explícita e renovação de códigos expirados quando há validade disponível. |
| 8–9 | Texto ampliado mantém hierarquia; ocultação visual afeta quantias marcadas e preserva contexto. |
| 10 | Resumos e histórico mantêm o mês selecionado, inclusive meses sem pagamentos. |
| 11 | Tema aplicado antes da primeira pintura; escolha explícita entre sistema, claro, escuro e alto contraste. |
| 12 | CSV de repasses conserva a busca e os filtros da tela. |
| 13 | Registro de contato mostra sucesso ou erro local, exige data quando necessária e preserva campos em falhas. |
| 14–15 | Relatórios distinguem indisponibilidade de ausência de dados; recuperação de senha não simula sucesso em erro. |
| 16 | Nota, vendedor e avaliação possuem rótulos associados aos campos. |
| 17 | Financeiro móvel apresenta registros com identificação e ações juntas; análise começa pelo contexto da proposta. |
| 18 | Obrigações e contratos aparecem antes dos históricos; propostas pendentes ganham prioridade na tela inicial. |
| 19 | Ficha organizada em Cliente, Proposta, Documentos e Revisão; dados e arquivos permanecem montados entre etapas. |
| 20 | Tokens comuns de fonte, controles, espaçamento e raios; escala visual aplicada às jornadas principais. A consolidação das áreas auxiliares continua incremental. |

A busca da loja foi movida para o início do menu. As preferências permanecem sincronizadas entre páginas e abas. A regra existente que oculta a oferta de instalação em TWA, WebView e PWA instalada foi preservada.

## Revisão e verificação

- Revisão independente estática do formulário, tema, checklist, CSV, pagamentos e contato. O único P2 identificado, perda do formulário em falha de transporte, foi corrigido e revisto.
- Lint geral sem erros ou avisos e checagem de tipos aprovados após integração.
- Compilação de produção aprovada; a imagem publicada deve ser a produzida pelo GitHub Actions para o commit desta entrega.
- Prévia local com dados fictícios: cliente em 390/430 px, loja em 360/430 px e análise do operador em 390 px. Conferidos tema escuro, entrada direta com preferência salva, ampliação e cartões de repasses. Corrigidos encaixes de navegação e cartões identificados nas capturas.
- Finais de linha originais preservados; conferência de whitespace usa `cr-at-eol` para os arquivos Windows existentes.

Não foram adicionados nem executados testes automatizados. A prévia não comprova uso em aparelho Android físico, TalkBack, pagamento bancário real, upload autenticado ou aprovação da Play Store. A mudança é no conteúdo web dos aplicativos; não altera o pacote Android. Não houve migration nem atualização de dependências.
