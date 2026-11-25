# Agente frontend/backend — operador
Mapeie /operador e todas as rotas filhas, com os perfis admin, analista e financeiro. Trabalhe com mocks ou homologação isolada, sem consultar documentos ou contas reais.
- Início e fila: hierarquia clara de pendências, filtros, busca, paginação estável e retorno à mesma posição. Distinga indisponível de zero.
- Análise de propostas: estados de carregamento/erro, fluxo de documentos fictícios, pedido de complemento, revisão humana e histórico. Não automatize decisões de crédito nem implemente pontuação nova.
- Lojas, clientes, unidades, suporte, tarefas e relatórios: conferir navegação, autorização, formulários, estados vazios, filtros e paridade com exportações.
- Financeiro: testar exibição de dados fictícios, indicadores e links de conciliação, repasses, tesouraria, fechamento e custos; sem iniciar operações reais. Respeite capabilities e estados já definidos.
- Valide o iframe de documentos na prévia: use recurso fictício isolado se necessário, sem liberar API privada nem relaxar proxy. Corrija o runner para distinguir documento principal de iframe, registrando ambos.
- Adicione regressões de UI e testes de autorização para cada mudança. Não remova recursos existentes sem justificativa e compatibilidade.
Entrega: mapa de jornadas, correções por rota, evidências por papel e lista de pendências reais.
