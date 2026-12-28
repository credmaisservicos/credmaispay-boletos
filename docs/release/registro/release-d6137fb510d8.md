# Release `release-d6137fb510d8`

- **Tag / commit:** `release-d6137fb510d8` / `d6137fb510d84552b59162e04d4c95fa5f388f40` (`main`, PR #279).
- **Imagem:** `crediario-boletos:release-d6137fb510d8`, digest `sha256:d80909a094a9bf7f26abd918b75066c28eea151ee193974846804197474f927a`, BUILD_ID `hMH-kRnvuGANRk8BzXGjy`.
- **Base:** `c7796beef853135229b0dd76dbd2afb0c6fa281e`, digest `sha256:34228361a2d2ac3732a7fffc919b44312258d59ff81b946aeaedccc1994841ea`.
- **Pacote incremental:** SHA-256 `12bc6468fcaf7f9c09f600333ed5c00b5c9c692ab5814a752c9135a9dec2f53e`.
- **Migrations:** nenhuma; rotinas não foram pausadas.
- **Escopo:** mantém a manutenção de fim de ano, com acesso ao painel operador somente para associação ativa `operator/admin`, tela `/recesso` com virada de 2027 e fogos, e API de parceiros respondendo `system_maintenance` até 02/01/2027 às 00h de Brasília. Inclui recriação forçada do container na ativação e no rollback, mesmo quando a tag estável `latest` não muda.

## Validação

- No sandbox: build de produção no commit exato, com 334/334 rotas; suíte operacional focada do PR #279 passou 31/31 e `bash -n deploy/release/activate.sh` passou.
- Candidato isolado: checksum e árvore do artefato conferidos; logins e CSS dos hosts canônicos e aliases responderam HTTP 200; site e portal do cliente 200; acesso não autenticado à rota de operador 307; `/recesso` 200.
- Preflight de produção: hosts públicos e aliases 200; portal do cliente 200; `/api/ready` 200; API de parceiros 503 com `system_maintenance`; acesso anônimo ao Supabase 401.

## Produção

- **Ativação:** 28/12/2026 às 17:58:41 UTC (14:58:41, horário de Brasília). Container `app-x9b64rxmrc4pq6e6smuakwiv` saudável na revisão `d6137fb510d84552b59162e04d4c95fa5f388f40`.
- Após ativação, o digest em execução e o digest aprovado coincidiram. A página pública, `/cliente` e a entrada da loja mostraram `SISTEMA EM MANUTENÇÃO`; `/api/ready`, `/recesso` e as páginas de entrada responderam HTTP 200. A rota protegida do operador sem sessão redirecionou com HTTP 307. A OpenAPI de parceiros respondeu HTTP 503 com `system_maintenance`; o Supabase recusou acesso REST anônimo com HTTP 401.
- **Backup pré-release:** `/opt/crediario/backups/pre-d6137fb510d8-20261228T175811Z.sql.gz`, SHA-256 `a14d7f846ebb3675d0b9c83aa8f20d3566a542440646d486fee260bf5e28671d`; `sha256sum -c` passou.
- **Rollback:** `crediario-boletos:rollback-pre-d6137fb510d8`; arquivo `rollback-image-34228361a2d2ac3732a7fffc919b44312258d59ff81b946aeaedccc1994841ea.tar.gz`, SHA-256 `e5dda089f16017da3169b011496ae25c3f174feb7efab902f94ef6d14a3c5651`; `sha256sum -c` passou.
- **Observação:** 31/31 amostras consecutivas ao longo de 30 minutos confirmaram container saudável, readiness 200, `/recesso` 200, API de parceiros 503 e bloqueio/redirecionamento de operador 307. O serviço cron estava ativo e não houve linhas com `error` nos logs do app desde a ativação.
- **Limite de verificação:** não foi feita autenticação interativa de operador/admin nem consulta autenticada à fila de webhooks e aos chamados. O teste cobriu as páginas de entrada e o redirecionamento sem sessão. Sessões Supabase já emitidas não foram revogadas; requisições diretas continuam sujeitas às RLS existentes.
