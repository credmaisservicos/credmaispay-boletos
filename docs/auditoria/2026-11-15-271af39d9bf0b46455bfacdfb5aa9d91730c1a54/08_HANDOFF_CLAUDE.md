# Handoff para Claude — implementação posterior

Use este diretório como entrada da Etapa B. A auditoria Etapa A terminou em modo somente leitura; não trate os achados como corrigidos.

## Contexto obrigatório

- baseline: `main` / `271af39d9bf0b46455bfacdfb5aa9d91730c1a54`;
- 13 achados: 5 P1, 7 P2, 1 P3;
- nenhuma alteração de aplicação foi feita;
- testes SQL, RLS real, Storage real, Asaas real, visão real, E2E e UI continuam sem homologação;
- `pnpm.cmd lint` e `pnpm.cmd typecheck` passaram; suíte completa e servidor foram bloqueados por `spawn EPERM`; build por fonte Google indisponível.

## Instrução de trabalho

1. Leia `00_SUMARIO_EXECUTIVO.md`, `04_ACHADOS.md`, `04_ACHADOS.json`, `07_PLANO_DE_CORRECAO.md` e `09_CHECKLIST_REAUDITORIA.md`.
2. Não altere `AGENTS.md`, regras de segurança, provedor Asaas ou modelo/autenticação nativos.
3. Corrija na ordem P1, escrevendo testes de regressão antes de mudar lógica quando possível.
4. Não trate apenas a action como correção: revalide papel/capacidade dentro de RPCs, policies e rotas `SECURITY DEFINER`.
5. Preserve decisão humana de crédito; IA só sugere e não deve recusar/bloquear.
6. Execute tudo somente em ambiente isolado. Não use produção, não publique migrations sem pedido e não exponha credenciais.
7. Ao concluir, execute a checklist e atualize cada achado com evidência de teste, commit e resultado.

## Perguntas que não podem ser ignoradas

- O Storage registra o objeto antes ou depois da RLS da unidade ativa? A policy continua segura em A ativa/B objeto?
- Escrita direta em `customers` é intencional? Se não, qual é o único RPC autorizado?
- Chargeback e recebimento adicional têm estado e responsável de revisão?
- A fila automática deve processar `in_review`? Como evitar dupla chamada paga?
- Qual é a regra de produto para parcela vencida sem boleto?
- Qual job realmente precisa `contents: write`?
