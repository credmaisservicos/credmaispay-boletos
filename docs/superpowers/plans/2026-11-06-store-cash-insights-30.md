# Caixa, carteira e desempenho — 30 melhorias

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Execução contínua e deploy autorizados na conversa e no AGENTS.md.

**Goal:** Tornar as telas financeiras da loja mais claras, úteis e confiáveis em desktop e celular.
**Architecture:** Manter RPCs e cálculos existentes. Organizar dados e falhas por seção. Reutilizar Metric, ErrorNote, ActionMenu, ConfirmAction, PendingSubmit e paginação. Compartilhar filtros de desempenho entre página e retorno das ações de metas.
**Tech Stack:** Next.js 16.4, React 19, TypeScript, Supabase, CSS existente.
**Spec:** Pedidos do usuário por próximas 30 melhorias; organização, espaçamento, botões e funções. PRODUCT.md e AGENTS.md mantêm regras financeiras, autenticação, RLS e autorização de publicação.

## Global Constraints

- Manter cores, tema claro e regras financeiras.
- Sem migrations, novas dependências ou testes automatizados, conforme instrução do desenvolvedor.
- Sem convites, mensagens, metas ou operações financeiras reais na conferência.
- Consultar apenas o projeto crediario em produção; publicar imagem do mesmo commit do CI, com rollback.

## Review Focus

- Uma RPC indisponível não deve criar zeros nem esconder dados independentes disponíveis.
- Metas sempre pertencem ao mês atual, mesmo com ranking de outro período.
- Identificador inválido de pessoa nunca deve alterar a meta geral da loja.
- Falha ao procurar meta existente não pode iniciar inserção; sessão e loja validadas em cada ação.
- Datas e filtros inválidos devem recuperar estado válido e manter ações legíveis em 320 px.

## Task 1 — Caixa do dia (1–10)

Files: src/app/loja/caixa/page.tsx; src/lib/preview/rpc.ts; src/styles/store-lists.css.
Interfaces: cashDay, shiftDay, DailyCash, store_daily_cash; não mudar a definição de valores do SQL nem do CSV.

- [x] 1. Separar cabeçalho, seletor do dia e navegação entre datas.
- [x] 2. Avisar quando data inválida ou futura foi substituída por hoje.
- [x] 3. Mostrar erro recuperável e suspender exportação/impressão com consulta indisponível.
- [x] 4. Agrupar CSV e impressão em ações identificadas com a data consultada.
- [x] 5. Adicionar atalhos para recebimentos, repasses e vendedores na própria página.
- [x] 6. Explicar que recebimentos de clientes e repasses da loja são valores distintos; dia atual parcial.
- [x] 7. Transformar tabela de recebimentos em cards rotulados no celular, mantendo total claro.
- [x] 8. Transformar repasses em cards mobile e abrir lista dos gerados no dia com filtro correto.
- [x] 9. Ordenar vendedores por valor, com cards mobile e acesso ao desempenho apenas para responsável.
- [x] 10. Melhorar vazio e recuperação do dia, incluindo demonstração somente leitura da RPC com fixtures existentes.

## Task 2 — Saúde da carteira (11–20)

Files: src/app/loja/relatorios/page.tsx; src/styles/store-lists.css.
Interfaces: store_portfolio_health, store_insights, store_benchmarks e store_fill_time independentes.

- [x] 11. Tratar falhas das quatro consultas separadamente, sem zeros fictícios.
- [x] 12. Exibir conversão e segmento disponíveis mesmo se a saúde principal falhar.
- [x] 13. Distinguir resultados do período, posição da carteira hoje e janelas fixas de 90 dias/6 meses.
- [x] 14. Corrigir sinal das variações de tempo e informar ausência de base na taxa de aprovação.
- [x] 15. Organizar navegação por seções e manter período selecionado em controles claros.
- [x] 16. Disponibilizar ações para caixa, recebíveis e clientes com atraso.
- [x] 17. Melhorar hierarquia, espaçamento e leitura de valores nos cards em telas pequenas.
- [x] 18. Exibir horários com quantidades legíveis e alternativa textual ao gráfico.
- [x] 19. Organizar dias da semana cronologicamente, indicando quantidades e ausência de dados.
- [x] 20. Ordenar produtos e motivos numericamente, com contexto explícito de amostra e estado vazio.

## Task 3 — Desempenho e metas (21–30)

Files: src/app/loja/desempenho/page.tsx; src/lib/store/performance-filters.ts; src/app/actions/store-{tools,edits}.ts; src/styles/store-lists.css.
Interfaces: filtros normalizados compartilhados; store_team_performance; metas de store_insights continuam do mês atual.

- [x] 21. Separar ranking selecionado e metas do mês atual, com atalhos e datas completas.
- [x] 22. Tratar erro das metas independentemente do ranking e bloquear edição de valores desconhecidos.
- [x] 23. Destacar totais de vendas, valor e solicitações do período, sem apresentar zero em falha.
- [x] 24. Buscar pessoa pelo nome de exibição retornado ou e-mail.
- [x] 25. Ordenar ranking por valor vendido, número de vendas, enviadas ou nome.
- [x] 26. Paginar 20 pessoas, preservar filtros e recuperar páginas inválidas.
- [x] 27. Exibir todas as colunas do ranking em cards rotulados no celular, com posição geral preservada.
- [x] 28. Recolher formulários de metas, com labels, envio pendente e confirmação de exclusão.
- [x] 29. Mostrar progresso acessível, quanto falta/quanto superou e mês atual; lista de metas independente da busca do ranking.
- [x] 30. Validar pessoa e escopo em salvar/apagar meta; não inserir após falha de leitura, conferir registro alterado e preservar filtros no retorno.

## Finalização

- [ ] Revisão independente do diff conforme executing-plans.
- [x] Lint, tipos, build e conferência de 1440/390/320 px sem mutações reais.
- [ ] Sincronizar origin/main, CI do commit final e deploy com rollback/saúde.
