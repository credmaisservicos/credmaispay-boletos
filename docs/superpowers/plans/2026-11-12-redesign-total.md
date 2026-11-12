# Redesign total dos painéis

O usuário deixou sob minha responsabilidade refazer todas as telas de todos os painéis, completar o que falta para um bom uso e fluxo e avisar no fim. Regras de design: `docs/design/sistema-paineis.md`.

## Como cada módulo é feito

1. Listar as telas e escolher o tipo de cada uma. Telas vizinhas não repetem o mesmo tipo.
2. Listar as ações que faltam para o fluxo, a partir do código e das tabelas existentes.
3. Mudança de banco entra numa migration do módulo. Ela é aplicada no staging na hora e em produção no fim.
4. Implementar em até 2 agentes paralelos, com módulos disjuntos e um escritor por arquivo.
5. Rodar lint, tipos e testes, fazer commit e publicar só no staging (`.superpowers/redesign-total/stage.sh`).
6. Rodar a conferência automática (rolagem lateral, espaço vazio, erros) e as fotos de celular, e corrigir.
7. Marcar o módulo como feito aqui.

Produção só recebe a versão final, depois que todas as migrations novas forem aplicadas lá com backup.

## Módulos

### Operador

- [x] Hoje: caixa, pendências, tarefas, atendimentos, suporte
- [x] Análise de crédito: fila, analise, solicitacoes, restricoes, consultas, pre-aprovados
- [x] Ficha da solicitação: solicitacoes/[id], suporte/[id], consultas/[id], renegociacoes/[id]
- [x] Cobrança e financeiro: cobranca-hoje, vencidas, cobrancas, cobrancas/lembretes, cobrancas/lote, repasses, conciliacao, fechamento, custos, tesouraria
- [x] Lojas: lojas, lojas/[id], lojas/[id]/cadastro, lojas/cadastros, lojas/cadastros/[id], lojas/nova, mensalidades, prospeccao, funil-comercial
- [x] Vendas e clientes: vendas, contratos, cancelamentos, pos-venda, clientes, clientes/[id]/contatos, clientes/[id]/editar, cpf/[cpf], contatos-invalidos, cadastros-parecidos, comunicados, avisos-clientes
- [x] Captação e resultados: rua, indicacoes, demonstracao, materiais, painel, relatorios, relatorios/atendimentos, relatorios/montar, safra, saude-lojas, indicadores, tv, avaliacoes
- [x] Sistema: configuracoes e as 20 subpáginas, feriados, mensagens, entregas, whatsapp, respostas, equipe, auditoria, seguranca, lgpd, saude, ajuda, conta, notificacoes, busca

### Loja

- [x] Início (bento)
- [x] Vendas: solicitacoes, solicitacoes/[id], resumo, venda, nova, fichas, agenda, orcamentos, simulador, consulta, consultas e subpáginas
- [x] Produtos: produtos, produtos/[id], produtos/novo, estoque, etiquetas
- [x] Clientes: clientes, clientes/[id], editar, novo, importar, recompra, pos-venda, funil-comercial, historico
- [x] Financeiro: repasses, recebiveis, caixa, cobrancas, relatorios, desempenho, mensalidade
- [x] Loja e equipe: perfil, equipe, conta, notificacoes, suporte, suporte/[id], ajuda, treinamento, materiais, divulgacao, mural, comunicados, novidades, avaliacoes, busca, tv

### Cliente (app)

Prioridade do dono: aceite e assinatura do contrato rápidos e fáceis (poucos toques, no celular, sem passo redundante) e o que vem logo depois (entrada por Pix na tela, carnê e primeiro vencimento claros). O lado da loja (aguardando aceite com QR/link, atualização automática, próximo passo único) entra no módulo Vendas da loja.


- [x] inicio, pagamentos, compras, compras/[saleId], financas, negociar, simular, oportunidades, indique, lojas, documentos, historico, avisos, atendimento, pos-venda, seguranca, mais, ajuda, login, link, confirmar-contato

### Rua

- [x] rua, agenda, comissoes, metas, nova, oportunidades, oportunidades/[id]/ficha

## Produção

Publicado em 2026-11-12: commit 7160a9e, rollback crediario-boletos:rollback-pre-7160a9e. Migrations 171 a 175 aplicadas em produção com backup pre-redesign-202611121412.sql.gz.
