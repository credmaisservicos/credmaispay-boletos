# Loja: próximas 30 melhorias

> Implementar com executing-plans, tarefa a tarefa, e revisão final do conjunto.

**Objetivo:** melhorar Solicitações, Clientes e Fichas online sem alterar cores ou regras comerciais.
**Arquitetura:** páginas servidor preservam sessão e RLS; controles de lista compartilhados apenas onde iguais. Filtros por GET, URLs preservadas, sem novas dependências ou migrations.
**Stack:** Next.js 16.4.3, React 19, TypeScript, CSS existente.
**Referências:** painel atual e Apple HIG adotados na fase anterior; Web Interface Guidelines consultadas novamente. Preservar botões azuis, superfícies claras e fonte atual.

## Restrições e revisão

- Perfis vendedor/caixa/gerente continuam separados pelas capacidades atuais; nenhuma decisão de crédito automatizada.
- Dados indisponíveis não viram zero; ações destrutivas mantêm confirmação.
- Filtros malformados, datas invertidas, páginas decimais/fora de faixa, nomes longos e telefones inválidos devem ter tratamento explícito.
- Conferir lint, tipos, build e interface somente leitura em 320/390/1440. Não adicionar/executar testes: instrução do desenvolvedor.
- Deploy contínuo autorizado: sincronizar main, CI, imagem do mesmo commit, rollback e saúde.

## Tarefa 1 — Solicitações

Arquivo: src/app/loja/solicitacoes/page.tsx; controles/CSS compartilhados.

1. [x] Preservar Cliente na loja ao submeter busca/filtros.
2. [x] Organizar filtros avançados em grade com rótulos visíveis.
3. [x] Exibir filtros ativos com remoção individual.
4. [x] Informar intervalo de registros e quantidade encontrada.
5. [x] Normalizar paginação decimal/infinita/negativa.
6. [x] Avisar intervalos de data ou valor invertidos.
7. [x] Acesso direto ao cadastro do cliente em cada solicitação.
8. [x] Perfil sem venda recebe ações de consulta, sem CTA de criação/conclusão.
9. [x] Limpar todos os filtros, incluindo situação.
10. [x] Erro de carregamento com botão de tentar novamente.

## Tarefa 2 — Clientes

Arquivo: src/app/loja/clientes/page.tsx; controles/CSS compartilhados.

11. [x] Seletor de segmento substitui a longa sequência de filtros.
12. [x] Rótulos visíveis para bairro e valor comprado.
13. [x] Filtros ativos removíveis e limpeza completa.
14. [x] Página inválida volta à primeira página sem simular lista vazia.
15. [x] Intervalo exibido e total de resultados.
16. [x] Nova solicitação a partir do cliente ativo, conforme permissão.
17. [x] Contato por WhatsApp disponível também fora de campanhas.
18. [x] Ligação com telefone brasileiro válido e país normalizado.
19. [x] Criação/importação/estados vazios coerentes com a capacidade de venda.
20. [x] Linhas móveis com informações e ações legíveis, sem duplicar CTA.

## Tarefa 3 — Fichas online

Arquivo: src/app/loja/fichas/page.tsx; helpers de filtro e contato.

21. [x] Busca por nome, CPF ou telefone no banco, com escopo da loja.
22. [x] Filtrar novas e em atendimento separadamente.
23. [x] Filtro de origem da ficha.
24. [x] Ordenar das mais antigas ou mais recentes.
25. [x] Filtrar período de recebimento com aviso de intervalo invertido.
26. [x] Separar identidade, proposta, origem e documentos em blocos legíveis.
27. [x] WhatsApp pede documentos quando o envio está incompleto.
28. [x] Explicar situação convertida/descartada e priorizar a ação adequada.
29. [x] Paginação preserva filtros e recupera página fora do intervalo.
30. [x] Falhas ao consultar anexos/vínculos têm aviso; status desconhecido não quebra a página.

## Entrega

- [x] Revisar diff e comportamento em demonstração sem gravar dados.
- [x] Lint, typegen, TypeScript e build.
- [ ] Commit, sincronização, push e CI.
- [ ] Deploy, saúde, HTTP e registro da entrega com 30 itens efetivamente concluídos.
