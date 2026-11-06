# Controles de ação claros em todos os módulos

**Objetivo:** aplicar o padrão de botão/seletor a todos os controles equivalentes ao antigo link “Filtros salvos”.

**Implementação:** classes `action-control` e `disclosure-button` com CSS compartilhado em `src/styles/action-controls.css`, importado pelo layout raiz. Migração determinística de classes JSX, preservando links, botões e disclosures nativos, destinos, handlers, confirmações, validações e permissões.

- [x] Inventariar operador, loja, cliente, portal, equipe de rua e componentes compartilhados.
- [x] Identificar 67 disclosures e 71 atalhos de ação sem aparência clara de controle, além das ações dinâmicas em tabelas.
- [x] Padronizar bordas, área de toque, foco, quebra de textos e espaçamento.
- [x] Preservar navegação, seletores em cartão, etapas do cadastro e documentos impressos.
- [x] Validar lint, tipos, build e revisão independente sem adicionar ou executar testes.
- [x] Conferir telas de 320, 390 e 1440 px e abrir apenas disclosures, sem enviar formulários.
- [ ] Publicar o artefato do commit validado, com rollback e saúde confirmada.

Nenhuma mudança de banco, dependência, regra financeira ou autenticação faz parte deste trabalho. Cores e tema claro permanecem os existentes.

## Evidências

- Comparação estática independente de 82 TSX: nenhuma alteração fora de `className`.
- Lint, tipos e build passaram.
- Prévia local de leitura em fila, cobranças, mensalidades, restrições, equipe, respostas, solicitações, clientes, bureau, mural, simulador, login, pagamentos e compras do cliente.
- Foram conferidos painéis fechados/abertos, larguras de 320/390/1440 px e texto ampliado; a fonte das ações acompanhou o aumento de 14 para 16,8 px.
- A revisão visual encontrou e corrigiu compressão dos botões na equipe e largura de ícone aplicada ao botão textual do login.
- Conferência final: 85 estados de tela sem transbordamento horizontal, controles abaixo de 44 px ou compressão vertical dos rótulos.
- Portal por token e equipe de rua receberam revisão estática dos controles compartilhados; não foram criadas sessões ou usados tokens de clientes reais.
