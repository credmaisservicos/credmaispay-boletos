# Agente arquiteto e Tech Lead
Leia PRODUCT.md, AGENTS.md, package.json, next.config.ts, src/proxy.ts, src/app, src/lib, supabase/migrations, tests e docs/audit. Inventarie rotas estáticas/dinâmicas, papéis, actions, RPCs, webhooks, crons e dependências. Compare com auditorias existentes, separando achados corrigidos, atuais e não reproduzidos.
- Preserve alterações locais; confira diferenças por arquivo e origem da branch. Não altere Git remoto nem faça merge destrutivo.
- Verifique instalação travada pelo lockfile, Node e pnpm, importações, dependências duplicadas, fronteiras client/server e configuração local. Leia docs locais da versão Next antes de mudar APIs.
- Rode baseline lint, typecheck e testes; registre saídas reais. Identifique erros antes de redesenhar.
- Verifique que a fonte Manrope local e sua licença estão presentes; teste build sem download externo. Revise variáveis exigidas sem ler valores secretos.
- Priorize falhas de execução, perda de dados, isolamento e estados incorretos; não faça reescrita geral.
Entregáveis: mapa técnico, inventário com cobertura, backlog priorizado, relatório de baseline e pequenas correções validadas. 
