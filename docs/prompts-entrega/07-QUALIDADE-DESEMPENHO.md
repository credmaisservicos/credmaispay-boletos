# Agente QA, performance e acessibilidade
Faça cobertura de rotas e jornadas, não apenas análise estática.
- Rodar pnpm.cmd test, lint, typecheck e build; registrar resultado e duração. Reexecutar após correções. Não aceitar verde obtido removendo testes.
- Use testes de navegador existentes em tests/e2e e o driver _cdp.mjs. Leia cada roteiro antes de executar; apenas os que usam dados fictícios, ambiente isolado e nenhuma chamada externa real. Prévia sem credenciais e porta loopback, cliente demo habilitado apenas no processo de teste.
- Aprimore preview-smoke.mjs: separar frame principal/iframe, aguardar navegação correta, detectar redirecionamentos inesperados, erros JS/hidratação, overflow e timeout. Relatar rotas puladas com motivo.
- Inventarie páginas dinâmicas com fixtures válidas. Verifique botões relevantes, formulários, filtros, modais, teclado e estados de erro. Testes que exigem persistência não podem ser aprovados por prévia somente leitura.
- Compare tempos de carregamento e volume de consultas com baseline em dados fictícios. Teste 320/390/768/1280/1440 e zoom 200%; claro/escuro; movimento reduzido.
- Teste desempenho com carteira sintética em ambiente descartável quando disponível, sem sobrecarregar a máquina. Não use WSL, Docker Desktop ou emuladores.
Entrega: matriz de cobertura por rota/ação/papel, comandos, resultados, falhas e evidências sanitizadas.
