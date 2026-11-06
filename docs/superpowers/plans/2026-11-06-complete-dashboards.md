# Dashboards completas — plano de implementação

> Execução: tarefas independentes por painel, com revisão e integração pelo agente principal.

**Objetivo:** organizar dono, loja e cliente com pendências prioritárias, indicadores claros, ações reais e boa leitura no celular.

**Arquitetura:** preservar Server Components, consultas autenticadas e componentes existentes. CSS limitado a cada dashboard; nenhuma dependência ou alteração de banco.

**Stack:** Next.js 16, React 19, TypeScript e CSS existente.

**Especificação:** proposta aprovada nesta conversa em 2026-11-06, baseada em PRODUCT.md.

## Restrições

- Preservar cores, tema claro, isolamento de loja e permissões.
- Não simular integrações financeiras ou inventar saldo, limite e métricas.
- Distinguir movimentos do período, saldos atuais e séries históricas.
- Botões de pelo menos 44 px; 12 px entre controles e 24–32 px entre grupos.
- Reaproveitar busca, notificações, perfil e navegação do shell.
- Não adicionar nem executar testes: validar com lint, tipos, build, revisão e inspeção visual sem gravações.
- Publicar imagem do commit validado, com rollback e conferência de saúde.

## Revisão prioritária

- Falha parcial não pode aparecer como zero, sucesso ou carteira quitada.
- Filtros inválidos e repetidos na URL devem ter fallback seguro.
- Alterar período não deve mudar o significado dos saldos atuais.
- Dados longos, listas vazias e telas de 320 px não podem esconder ações.
- Atalhos devem chegar a rotas/filtros existentes e respeitar o papel do usuário.

## Dono / operador

Arquivos: `src/app/operador/painel/page.tsx`, `dashboard.css` na mesma pasta.

- [x] Organizar cabeçalho, ações rápidas e filtros de período.
- [x] Mostrar fila prioritária e contadores reais com consultas limitadas e erros explícitos.
- [x] Separar quatro indicadores principais, saldos e desempenho.
- [x] Carteira atual com valores acessíveis e séries históricas identificadas.
- [x] Buscar/paginar lojas carregadas; tabela no desktop e cartões no celular.
- [ ] Validar e publicar com rollback.

## Loja

Arquivos: `src/app/loja/page.tsx`, `store-dashboard.css` na mesma pasta.

- [x] Eliminar indicadores duplicados e priorizar ações pendentes.
- [x] Preservar primeiros passos, metas, avisos, gráficos e restrições por perfil.
- [x] Organizar solicitações e repasses recentes com ações acessíveis no celular.
- [ ] Validar e publicar com rollback.

## Cliente

Arquivos: `src/app/cliente/(app)/inicio/page.tsx`, `customer-dashboard.css` na mesma pasta.

- [x] Destacar parcela prioritária, avisos relevantes e acessos rápidos.
- [x] Organizar resumo mensal e compras com dados existentes e sem indicadores fictícios.
- [x] Preservar contratos, atendimento, recibos, estados vazios e erros.
- [ ] Validar e publicar com rollback.

## Evidência e decisões de execução

- Os três painéis foram concluídos em paralelo e serão publicados juntos no mesmo artefato.
- Lint e tipos passaram. Build final retornou `build_exit=0`.
- Revisão estática independente: sem achados importantes, incluindo os ajustes finais de CSS.
- Inspeção local de leitura: dono, responsável, funcionário e cliente; larguras de 320, 390 e 1440 px, blocos expandidos, busca vazia, página fora do intervalo e parâmetros repetidos.
- Nenhum transbordamento horizontal ou controle visível abaixo de 44 px nas telas inspecionadas.
- A demonstração não emula todas as RPCs históricas. Esses blocos exibem indisponibilidade explicitamente; nenhum resultado foi inventado para ocultar a limitação da prévia.
- Nenhum teste automatizado, operação financeira, alteração de banco ou atualização de dependência foi executado.
