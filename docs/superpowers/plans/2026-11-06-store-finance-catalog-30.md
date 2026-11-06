# Loja: mais 30 melhorias em financeiro e catálogo

> Executar com executing-plans, revisão final e deploy contínuo autorizado.

**Objetivo:** melhorar Recebimentos, Repasses, Produtos e Estoque, preservando cores, cálculos e permissões.
**Arquitetura:** páginas servidor com sessão/RLS existentes; filtros GET e controles da fase anterior; sem dependências ou migrations. Helpers puros para o mesmo filtro no calendário e CSV.
**Referências:** painel atual, Apple HIG já adotado e Web Interface Guidelines; manter superfície clara, botões azuis e espaçamento consistente.
**Conferência:** lint/tipos/build, interface de demonstração em 320/390/1440, filtros/links/estados vazios sem operações reais. Não executar testes de projeto (instrução do desenvolvedor).
**Revisão:** falha parcial não vira zero; financeiro limitado ao papel correto; período e exportação coerentes; listas longas paginadas; movimentação não presume variação.

## Recebimentos — 8 melhorias

1. [x] Dados financeiros indisponíveis aparecem como — com nova tentativa.
2. [x] Seletor de horizonte: 3, 6, 12 meses ou todo o calendário.
3. [x] Seletor de situação: a vencer, em atraso ou ambas.
4. [x] Total e quantidade do período separados do resumo da carteira.
5. [x] Gráfico e meses ordenados com ano e situação identificados.
6. [x] CSV respeita exatamente os filtros do calendário.
7. [x] Estado vazio distingue filtro sem resultado de ausência de vendas, com ações autorizadas.
8. [x] Downloads em menu organizado, com OFX explicitamente de todos os repasses concluídos.

## Repasses — 10 melhorias

9. [x] Falhas de resumo, destino e ranking têm tratamento próprio, sem zeros falsos.
10. [x] Filtros com rótulos visíveis e grade responsiva.
11. [x] Remoção individual de filtros e limpeza completa.
12. [x] Atalhos de período preservam busca, origem e situação.
13. [x] Histórico em páginas de 50 em vez de renderizar até 500 registros.
14. [x] Intervalo carregado, limite e total do filtro explicados.
15. [x] Página numérica inválida normalizada e limitada.
16. [x] Datas reais validadas e aviso de período invertido.
17. [x] Filtro de parcelas de acordo também disponível no CSV.
18. [x] Cartões móveis com botões para proposta e suporte em repasse em revisão.

## Produtos — 8 melhorias

19. [x] Contagem Todos coerente com itens ativos e inativos exibidos.
20. [x] Ordenação por nome, preço e estoque.
21. [x] Paginação em 24 cartões com filtros preservados.
22. [x] Filtros ativos removíveis e limpeza completa.
23. [x] Falha na consulta de variações não exibe estoque como se fosse confirmado.
24. [x] Vender e movimentar somente para perfis autorizados.
25. [x] SKU e marca visíveis nos cartões, com identificação clara do produto.
26. [x] Desativação com confirmação e menu somente quando há ações disponíveis.

## Estoque — 4 melhorias

27. [x] Filtro explícito de produto e motivo no histórico, com remoção individual.
28. [x] Paginação recupera página fora de faixa, incluindo erro PGRST103.
29. [x] Histórico legível em cartões móveis com rótulos e ações acessíveis.
30. [x] Movimento seguro: envio pendente, formulário bloqueado quando dados falham e escolha explícita da variação.

## Entrega

- [ ] Revisão independente, lint, tipos e build.
- [ ] Sincronizar main, publicar imagem do commit, rollback e verificar saúde/HTTP.
