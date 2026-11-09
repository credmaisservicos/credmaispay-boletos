# Correção do retorno da equipe de rua

**Objetivo:** impedir que parâmetros inválidos da URL quebrem o painel de coordenador, preservando as mensagens e permissões existentes.

**Causa reproduzida:** `TEAM_MESSAGES[equipe]` aceita propriedades herdadas. `equipe=__proto__` entrega um objeto ao React e causa falha de renderização. A página também declara parâmetros repetidos como texto simples.

**Escopo:** `src/app/rua/page.tsx` e regressões no harness existente `tests/qa-flows.test.mjs`. Reutilizar `queryText` e a verificação de propriedade própria já adotadas nos demais painéis. Sem migration, dependência, mudança visual ou regra financeira.

## Execução

- [x] Reproduzir a falha com a página real e o renderizador React, isolando somente autenticação e I/O.
- [x] Acrescentar regressões para chaves herdadas, parâmetros repetidos e mensagens válidas; confirmar falha antes da correção.
- [x] Normalizar o parâmetro e aceitar somente chaves próprias do mapa de mensagens.
- [x] Rodar regressões, suíte Node (80 testes), lint e tipos; revisão independente sem bloqueadores.
- [ ] Confirmar build Linux na CI do commit exato. Evitar build Docker local e compilação na VPS.
- [ ] Sincronizar com origin/main e publicar o commit exato via CI, com rollback e saúde, conforme autorização contínua.

## Restrições

Preservar os documentos locais da rodada anterior e a loja real. Não usar WSL ou Docker local. Nenhuma mensagem, gravação de QA ou operação financeira necessária para este teste.

A evidência de publicação posterior ao commit ficará em .superpowers/improvements-20261108/release.json.
