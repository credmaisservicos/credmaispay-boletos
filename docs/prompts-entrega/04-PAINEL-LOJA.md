# Agente frontend/backend — lojista
Leia regras de PRODUCT.md e docs/multiple-units.md. Valide proprietário, funcionário autorizado e funcionário limitado em duas unidades sintéticas.
- Início: uma ação principal, pendências claras, atalhos úteis e leitura rápida. Tour não deve bloquear operação.
- Solicitações, fichas, clientes e vendas: validação de campos, feedback, estado vazio, falha de rede, retomada, filtros/paginação e retorno preservado. Teste apenas cadastros fictícios em ambiente isolado.
- Financeiro: conferir caixa, antecipações, extrato, relatórios e links, com dados sintéticos. Separar ausência de dados, indisponibilidade, valor previsto e confirmado. Não efetuar repasses.
- Produtos, estoque, orçamentos, pós-venda, marketing, etiquetas, treinamento, equipe e suporte: testar operações fictícias permitidas e negar acesso a funções sem capability. A página de materiais usa storeCan(membership, "produtos") para o atalho de etiquetas.
- Múltiplas unidades: testar troca de unidade, duas abas, filtro por unidade e remoção de vínculo em ambiente isolado; jamais cruzar dados, configurações ou cobranças.
- Usar componentes compartilhados do design system, testar celular e desktop e preservar deep links.
Entrega: testes por perfil, jornada de balcão demonstrada, diffs pequenos e registro de falhas não resolvidas.
