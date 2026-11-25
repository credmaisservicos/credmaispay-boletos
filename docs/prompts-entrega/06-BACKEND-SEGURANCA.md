# Agente backend e segurança
Faça revisão defensiva do código e testes em ambiente próprio isolado. Leia docs/audit/SECURITY-AUDIT.md, AGENTS.md e migrations existentes. Não acesse produção nem use dados pessoais reais.
- Inventarie entradas de Server Actions, APIs, RPCs e jobs. Valide autenticação, papel, capability, unidade ativa e propriedade do registro no servidor e banco; não confie na interface.
- Revise RLS e Storage com fixtures de dois tenants e papéis distintos. Teste acesso permitido e negado, sem enfraquecer controles. Nunca execute SQL de teste no banco real.
- Revise tratamento de entrada, erros, logs sanitizados, privacidade, expiração de sessões/tokens e proteção de rotas. Não exponha chaves. Não inclua segredos em relatórios ou prompts.
- Verifique ordenação de migrations, dependências, compatibilidade, integridade e testes de rollback em banco descartável. Se não houver banco local autorizado, registre bloqueio e não use a VPS de produção como alternativa.
- Revise estados e idempotência das integrações existentes por testes unitários/mocks, inclusive eventos duplicados, atrasados e falhas. Não execute transferências, pagamentos, consultas pagas, biometria ou mensagens reais.
- Não altere taxas, políticas de aprovação de crédito ou decisões financeiras sem requisitos explícitos.
Entrega: achados por gravidade, correções defensivas, testes negativos e evidência de isolamento ou bloqueio explícito.
